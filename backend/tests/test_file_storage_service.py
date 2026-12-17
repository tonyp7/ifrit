import asyncio
import hashlib
import io
import logging
import stat
import uuid
from pathlib import Path

import pytest
from PIL import Image
from sqlalchemy import Delete, delete, func, select, text, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.models.file import File, SettingFile, StoredFile
from app.models.user import User
from app.services import file_storage_service as storage
from tests.conftest import TEST_MAX_UPLOAD_BYTES
from tests.factories import create_user
from tests.image_helpers import jpeg_bytes, make_upload, png_bytes, webp_bytes


async def _admin(db: AsyncSession) -> User:
    existing = (
        await db.execute(select(User).where(User.name_id == "admin@example.com"))
    ).scalar_one_or_none()
    if existing is not None:
        return existing
    return await create_user(
        db, name_id="admin@example.com", password="pw", role_name="administrator"
    )


async def _attach(db: AsyncSession, data: bytes, filename: str, user=None) -> File:
    user = user or await _admin(db)
    return await storage.attach_setting_file(
        db,
        upload=make_upload(data, filename),
        setting_key="org_logo",
        uploaded_by=user,
    )


def _stored_files_on_disk(root: Path) -> list[Path]:
    return [
        p
        for p in root.rglob("*")
        if p.is_file() and storage.TMP_DIR_NAME not in p.parts
    ]


def _staged_files(root: Path) -> list[Path]:
    tmp = root / storage.TMP_DIR_NAME
    return [p for p in tmp.rglob("*") if p.is_file()] if tmp.exists() else []


async def _count(db: AsyncSession, model: type) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


async def _assert_nothing_persisted(db: AsyncSession, root: Path) -> None:
    assert await _count(db, File) == 0
    assert await _count(db, StoredFile) == 0
    assert _stored_files_on_disk(root) == []
    assert _staged_files(root) == []


# --- storage layout --------------------------------------------------------------


@pytest.mark.parametrize(
    ("data", "name", "content_type", "extension"),
    [
        (png_bytes(), "logo.png", "image/png", ".png"),
        (jpeg_bytes(), "logo.JPEG", "image/jpeg", ".jpg"),
        (webp_bytes(), "logo.webp", "image/webp", ".webp"),
    ],
)
async def test_stores_images_in_a_hash_sharded_path(
    db_session, _storage_settings, data, name, content_type, extension
):
    file = await _attach(db_session, data, name)

    stored = file.stored_file
    assert stored.detected_content_type == content_type
    assert stored.status == "ready"
    path = storage.resolve_storage_path(stored.bucket_key)
    assert path.suffix == extension
    assert path.parent.parts[-2:] == (
        stored.checksum_sha256[0:2],
        stored.checksum_sha256[2:4],
    )
    content = path.read_bytes()
    assert hashlib.sha256(content).hexdigest() == stored.checksum_sha256
    assert stored.size_bytes == len(content)
    # Owner read/write and group read only.
    assert stat.S_IMODE(path.stat().st_mode) == 0o640
    assert _staged_files(_storage_settings) == []


async def test_client_file_name_is_never_used_on_disk(db_session, _storage_settings):
    file = await _attach(db_session, png_bytes(), "../../evil.php.png")

    on_disk = _stored_files_on_disk(_storage_settings)
    assert len(on_disk) == 1
    assert on_disk[0].resolve().is_relative_to(_storage_settings.resolve())
    assert "evil" not in str(on_disk[0])
    assert on_disk[0].suffix == ".png"
    assert file.original_filename == "evil.php.png"


def test_a_path_escaping_the_root_is_refused():
    with pytest.raises(storage.StoragePathError):
        storage.resolve_storage_path("../../etc/passwd")
    with pytest.raises(storage.StoragePathError):
        storage.resolve_storage_path("/etc/passwd")


# --- validation ------------------------------------------------------------------


async def test_disallowed_extension_is_rejected(db_session, _storage_settings):
    gif = io.BytesIO()
    Image.new("RGB", (4, 4)).save(gif, format="GIF")

    with pytest.raises(storage.UnsupportedFileTypeError):
        await _attach(db_session, gif.getvalue(), "logo.gif")
    await _assert_nothing_persisted(db_session, _storage_settings)


async def test_script_disguised_as_png_is_rejected(db_session, _storage_settings):
    with pytest.raises(storage.UnsupportedFileTypeError):
        await _attach(db_session, b"<?php system($_GET['c']); ?>", "logo.png")
    await _assert_nothing_persisted(db_session, _storage_settings)


async def test_extension_disagreeing_with_content_is_rejected(
    db_session, _storage_settings
):
    with pytest.raises(storage.UnsupportedFileTypeError):
        await _attach(db_session, png_bytes(), "logo.jpg")
    await _assert_nothing_persisted(db_session, _storage_settings)


async def test_oversized_upload_is_rejected(db_session, _storage_settings):
    data = png_bytes() + b"\0" * TEST_MAX_UPLOAD_BYTES

    with pytest.raises(storage.FileTooLargeError):
        await _attach(db_session, data, "logo.png")
    await _assert_nothing_persisted(db_session, _storage_settings)


async def test_upload_at_the_limit_is_accepted(db_session):
    image = png_bytes()
    # Trailing bytes after the PNG's end chunk are ignored by the decoder, which is what
    # lets this valid image be exactly as large as the limit.
    data = image + b"\0" * (TEST_MAX_UPLOAD_BYTES - len(image))
    assert len(data) == settings.max_upload_bytes

    file = await _attach(db_session, data, "logo.png")

    assert file.stored_file.size_bytes < len(data)


async def test_corrupt_image_is_rejected(db_session, _storage_settings):
    truncated = png_bytes((200, 200))[:200]

    with pytest.raises(storage.InvalidImageError):
        await _attach(db_session, truncated, "logo.png")
    await _assert_nothing_persisted(db_session, _storage_settings)


async def test_decompression_bomb_is_rejected(db_session, _storage_settings):
    # A flat 6000x6000 canvas compresses to a few KB but is 36 megapixels once decoded.
    buffer = io.BytesIO()
    Image.new("L", (6000, 6000)).save(buffer, format="PNG", optimize=True)
    assert len(buffer.getvalue()) < TEST_MAX_UPLOAD_BYTES

    with pytest.raises(storage.InvalidImageError):
        await _attach(db_session, buffer.getvalue(), "logo.png")
    await _assert_nothing_persisted(db_session, _storage_settings)


async def test_rejection_is_logged_with_its_reason(db_session, caplog):
    with (
        caplog.at_level(logging.WARNING, logger=storage.logger.name),
        pytest.raises(storage.UnsupportedFileTypeError),
    ):
        await _attach(db_session, b"nope", "logo.gif")

    assert "reason=unsupported_type" in caplog.text
    assert "logo.gif" in caplog.text


# --- re-encoding -----------------------------------------------------------------


def _stored_image(file: File) -> Image.Image:
    path = storage.resolve_storage_path(file.stored_file.bucket_key)
    return Image.open(io.BytesIO(path.read_bytes()))


async def test_exif_metadata_is_removed(db_session):
    original = jpeg_bytes(gps=True)
    assert len(Image.open(io.BytesIO(original)).getexif()) > 0

    file = await _attach(db_session, original, "photo.jpg")

    assert len(_stored_image(file).getexif()) == 0


async def test_exif_orientation_is_applied_to_the_pixels(db_session):
    # Orientation 6 means "rotate 90 degrees clockwise to display upright".
    file = await _attach(db_session, jpeg_bytes((40, 20), orientation=6), "photo.jpg")

    image = _stored_image(file)
    assert image.size == (20, 40)
    assert image.getexif().get(0x0112) is None


async def test_png_transparency_is_kept(db_session):
    original = png_bytes((8, 8), "RGBA", (255, 0, 0, 0))

    file = await _attach(db_session, original, "logo.png")

    image = _stored_image(file)
    assert image.mode == "RGBA"
    pixel = image.getpixel((0, 0))
    assert isinstance(pixel, tuple) and pixel[3] == 0


async def test_stored_bytes_are_not_the_original_bytes(db_session):
    original = png_bytes() + b"<script>alert(1)</script>"

    file = await _attach(db_session, original, "logo.png")

    content = storage.resolve_storage_path(file.stored_file.bucket_key).read_bytes()
    assert b"<script>" not in content


# --- display name ----------------------------------------------------------------


def test_display_name_loses_control_characters_and_path_parts():
    assert storage.sanitize_display_name("a\nb\x00c.png") == "abc.png"
    assert storage.sanitize_display_name("C:\\dir\\logo.png") == "logo.png"
    assert storage.sanitize_display_name("") == "file"
    assert storage.sanitize_display_name(None) == "file"


def test_display_name_is_capped_at_255_characters():
    assert len(storage.sanitize_display_name("x" * 400 + ".png")) == 255


# --- atomicity and failure -------------------------------------------------------


async def test_a_failed_write_leaves_nothing_behind(
    db_session, _storage_settings, monkeypatch
):
    def fail(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(storage, "_move_into_place", fail)

    with pytest.raises(OSError, match="disk full"):
        await _attach(db_session, png_bytes(), "logo.png")
    await _assert_nothing_persisted(db_session, _storage_settings)


async def test_a_failure_after_the_write_removes_the_written_file(
    db_session, _storage_settings, monkeypatch
):
    user = await _admin(db_session)
    real_commit = db_session.commit

    async def failing_commit():
        raise RuntimeError("commit failed")

    monkeypatch.setattr(db_session, "commit", failing_commit)
    with pytest.raises(RuntimeError, match="commit failed"):
        await storage.attach_setting_file(
            db_session,
            upload=make_upload(png_bytes(), "logo.png"),
            setting_key="org_logo",
            uploaded_by=user,
        )
    monkeypatch.setattr(db_session, "commit", real_commit)

    assert _stored_files_on_disk(_storage_settings) == []
    assert _staged_files(_storage_settings) == []
    assert await _count(db_session, File) == 0


# --- persistence: dedup and replace ----------------------------------------------


async def test_same_content_uploaded_again_is_stored_once(
    db_session, _storage_settings
):
    data = png_bytes((16, 16))
    first = await _attach(db_session, data, "logo.png")

    second = await _attach(db_session, data, "again.png")

    assert second.id != first.id
    assert second.stored_file_id == first.stored_file_id
    assert await _count(db_session, StoredFile) == 1
    assert len(_stored_files_on_disk(_storage_settings)) == 1
    assert _staged_files(_storage_settings) == []


async def test_replace_leaves_exactly_one_logo(db_session):
    first = await _attach(db_session, png_bytes((10, 10)), "one.png")

    second = await _attach(db_session, jpeg_bytes((12, 12)), "two.jpg")

    assert second.id != first.id
    assert await _count(db_session, SettingFile) == 1
    assert await _count(db_session, File) == 1
    current = await storage.get_setting_file(db_session, "org_logo")
    assert current is not None
    assert current.id == second.id
    assert current.original_filename == "two.jpg"


async def test_failed_replace_keeps_the_current_logo(db_session, _storage_settings):
    first = await _attach(db_session, png_bytes(), "one.png")
    before = _stored_files_on_disk(_storage_settings)

    with pytest.raises(storage.UnsupportedFileTypeError):
        await _attach(db_session, b"not an image", "two.png")

    current = await storage.get_setting_file(db_session, "org_logo")
    assert current is not None
    assert current.id == first.id
    assert _stored_files_on_disk(_storage_settings) == before
    assert _staged_files(_storage_settings) == []


async def test_concurrent_replacements_leave_exactly_one_logo(db_session):
    import asyncio

    user = await _admin(db_session)
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)

    async def upload(data: bytes, name: str) -> File:
        async with factory() as session:
            return await storage.attach_setting_file(
                session,
                upload=make_upload(data, name),
                setting_key="org_logo",
                uploaded_by=user,
            )

    results = await asyncio.gather(
        upload(png_bytes((10, 10)), "a.png"), upload(png_bytes((11, 11)), "b.png")
    )

    assert len(results) == 2
    assert await _count(db_session, SettingFile) == 1
    assert await _count(db_session, File) == 1


async def test_replacement_survives_being_replaced_before_it_returns(
    db_session, monkeypatch
):
    """An upload that committed must succeed even when another upload replaces its file
    before it returns: it used to reload the file after committing and find nothing."""
    user = await _admin(db_session)
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    real_discard = storage._discard
    replaced = {"done": False}

    async def discard_after_a_rival_replaced_it(path):
        # Runs right after the first upload committed, which is the window that matters.
        if not replaced["done"]:
            replaced["done"] = True
            async with factory() as other:
                await storage.attach_setting_file(
                    other,
                    upload=make_upload(png_bytes((11, 11)), "b.png"),
                    setting_key="org_logo",
                    uploaded_by=user,
                )
        await real_discard(path)

    monkeypatch.setattr(storage, "_discard", discard_after_a_rival_replaced_it)

    async with factory() as session:
        result = await storage.attach_setting_file(
            session,
            upload=make_upload(png_bytes((10, 10)), "a.png"),
            setting_key="org_logo",
            uploaded_by=user,
        )

    assert result.original_filename == "a.png"
    assert result.stored_file is not None
    assert await _count(db_session, SettingFile) == 1
    assert await _count(db_session, File) == 1


async def test_delete_setting_file_reports_whether_anything_was_removed(db_session):
    assert await storage.delete_setting_file(db_session, "org_logo") is False
    await _attach(db_session, png_bytes(), "logo.png")
    assert await storage.delete_setting_file(db_session, "org_logo") is True
    assert await storage.get_setting_file(db_session, "org_logo") is None


# --- system read of a setting file -----------------------------------------------


async def test_read_setting_file_bytes_returns_the_stored_bytes(db_session):
    file = await _attach(db_session, png_bytes((12, 12)), "logo.png")

    content = await storage.read_setting_file_bytes(db_session, "org_logo")

    on_disk = storage.resolve_storage_path(file.stored_file.bucket_key).read_bytes()
    assert content == on_disk
    assert content is not None
    assert Image.open(io.BytesIO(content)).size == (12, 12)


async def test_read_setting_file_bytes_is_none_without_a_record(db_session):
    assert await storage.read_setting_file_bytes(db_session, "org_logo") is None


@pytest.mark.parametrize(
    "status", ["pending", "scanning", "processing", "rejected", "failed"]
)
async def test_read_setting_file_bytes_is_none_unless_the_file_is_ready(
    db_session, status
):
    file = await _attach(db_session, png_bytes(), "logo.png")
    await db_session.execute(
        update(StoredFile)
        .where(StoredFile.id == file.stored_file_id)
        .values(status=status)
    )
    await db_session.commit()

    assert await storage.read_setting_file_bytes(db_session, "org_logo") is None


async def test_read_setting_file_bytes_raises_for_a_missing_disk_file(db_session):
    file = await _attach(db_session, png_bytes(), "logo.png")
    storage.resolve_storage_path(file.stored_file.bucket_key).unlink()

    with pytest.raises(FileNotFoundError):
        await storage.read_setting_file_bytes(db_session, "org_logo")


async def test_read_setting_file_bytes_raises_for_a_path_outside_the_root(db_session):
    file = await _attach(db_session, png_bytes(), "logo.png")
    await db_session.execute(
        update(StoredFile)
        .where(StoredFile.id == file.stored_file_id)
        .values(bucket_key="../../etc/passwd")
    )
    await db_session.commit()

    with pytest.raises(storage.StoragePathError):
        await storage.read_setting_file_bytes(db_session, "org_logo")


# --- generated files ---------------------------------------------------------------------------

PDF = b"%PDF-1.7 generated"


async def _generated(db: AsyncSession, content: bytes = PDF, name: str = "INV-1.pdf"):
    user = await _admin(db)
    return await storage.store_generated_file(
        db, content=content, display_name=name, kind="invoice", uploaded_by=user.id
    )


async def test_a_generated_file_is_stored_like_an_upload(db_session, _storage_settings):
    stored = await _generated(db_session)
    await db_session.commit()

    content = stored.file.stored_file
    assert content.detected_content_type == "application/pdf"
    assert content.checksum_sha256 == hashlib.sha256(PDF).hexdigest()
    digest = content.checksum_sha256
    path = _storage_settings / digest[0:2] / digest[2:4] / Path(content.bucket_key).name
    assert content.bucket_key == f"{digest[0:2]}/{digest[2:4]}/{path.name}"
    assert path.suffix == ".pdf" and path.read_bytes() == PDF
    assert stat.S_IMODE(path.stat().st_mode) == 0o640
    assert (
        stored.file.kind == "invoice" and stored.file.original_filename == "INV-1.pdf"
    )
    # Nothing is left in the staging folder.
    assert list((_storage_settings / ".tmp").iterdir()) == []


async def test_identical_generated_content_is_stored_once(
    db_session, _storage_settings
):
    first = await _generated(db_session)
    second = await _generated(db_session, name="INV-2.pdf")
    await db_session.commit()

    assert first.file.stored_file_id == second.file.stored_file_id
    assert first.file.id != second.file.id
    assert first.written is not None and second.written is None
    count = (
        await db_session.execute(select(func.count()).select_from(StoredFile))
    ).scalar_one()
    assert count == 1
    assert list((_storage_settings / ".tmp").iterdir()) == []


async def test_a_failed_store_removes_the_staged_file(
    db_session, _storage_settings, monkeypatch: pytest.MonkeyPatch
):
    async def failing(*args, **kwargs):
        raise RuntimeError("database down")

    monkeypatch.setattr(storage, "_store_content", failing)
    with pytest.raises(RuntimeError):
        await _generated(db_session)
    assert list((_storage_settings / ".tmp").iterdir()) == []


async def test_a_rolled_back_generated_file_can_be_discarded(
    db_session, _storage_settings
):
    stored = await _generated(db_session)
    await db_session.rollback()
    assert stored.written is not None and stored.written.exists()

    await storage.discard_generated_file(stored)

    assert not stored.written.exists()


async def test_the_generic_download_never_serves_an_invoice_file(db_session):
    stored = await _generated(db_session)
    await db_session.commit()
    for role in ("administrator", "billing", "manager"):
        user = await create_user(
            db_session, name_id=f"{role}@x.com", password="pw", role_name=role
        )
        await db_session.refresh(user, ["roles"])
        assert not await storage.user_can_access_file(db_session, user, stored.file)


# --- deleting unreferenced content ---------------------------------------------------------


async def _unreferenced(db: AsyncSession, content: bytes = PDF) -> StoredFile:
    """Committed stored content whose only attachment has been removed again."""
    stored = await _generated(db, content)
    await db.commit()
    await db.execute(delete(File).where(File.id == stored.file.id))
    await db.commit()
    return stored.file.stored_file


async def test_release_deletes_unreferenced_content(db_session, _storage_settings):
    content = await _unreferenced(db_session)

    await storage.release_stored_content(db_session, content.id)

    assert await _count(db_session, StoredFile) == 0
    assert _stored_files_on_disk(_storage_settings) == []


async def test_release_keeps_referenced_content(db_session, _storage_settings):
    await _generated(db_session)
    kept = await _generated(db_session, name="INV-2.pdf")
    await db_session.commit()

    await storage.release_stored_content(db_session, kept.file.stored_file_id)

    assert await _count(db_session, StoredFile) == 1
    assert len(_stored_files_on_disk(_storage_settings)) == 1


async def test_release_of_content_that_is_already_gone(db_session):
    await storage.release_stored_content(db_session, uuid.uuid4())


async def test_release_when_the_disk_file_is_already_missing(db_session, caplog):
    content = await _unreferenced(db_session)
    storage.resolve_storage_path(content.bucket_key).unlink()

    with caplog.at_level(logging.ERROR, logger=storage.__name__):
        await storage.release_stored_content(db_session, content.id)

    assert await _count(db_session, StoredFile) == 0
    assert caplog.records == []


async def test_release_logs_a_disk_file_that_cannot_be_removed(
    db_session, monkeypatch: pytest.MonkeyPatch, caplog
):
    content = await _unreferenced(db_session)

    async def failing(path: Path) -> None:
        raise PermissionError(13, "Permission denied", str(path))

    monkeypatch.setattr(storage, "_discard", failing)
    with caplog.at_level(logging.ERROR, logger=storage.__name__):
        await storage.release_stored_content(db_session, content.id)

    assert await _count(db_session, StoredFile) == 0
    assert "PermissionError" in caplog.text
    assert content.bucket_key not in caplog.text


async def test_release_leaves_the_disk_file_when_the_row_cannot_be_deleted(
    db_session, _storage_settings, monkeypatch: pytest.MonkeyPatch, caplog
):
    content = await _unreferenced(db_session)

    class FailingSession(AsyncSession):
        async def execute(self, statement, *args, **kwargs):
            if isinstance(statement, Delete):
                raise OperationalError("DELETE", {}, Exception("database down"))
            return await super().execute(statement, *args, **kwargs)

    monkeypatch.setattr(storage, "AsyncSession", FailingSession)
    with caplog.at_level(logging.ERROR, logger=storage.__name__):
        await storage.release_stored_content(db_session, content.id)

    assert await _count(db_session, StoredFile) == 1
    assert storage.resolve_storage_path(content.bucket_key).read_bytes() == PDF
    assert "OperationalError" in caplog.text


async def test_release_never_unlinks_a_path_outside_the_root(
    db_session, _storage_settings, caplog
):
    content = await _unreferenced(db_session)
    outside = _storage_settings.parent / "outside.txt"
    outside.write_text("not ours")
    await db_session.execute(
        update(StoredFile)
        .where(StoredFile.id == content.id)
        .values(bucket_key="../outside.txt")
    )
    await db_session.commit()

    with caplog.at_level(logging.ERROR, logger=storage.__name__):
        await storage.release_stored_content(db_session, content.id)

    assert outside.read_text() == "not ours"
    assert "StoragePathError" in caplog.text


async def _wait_until_blocked_on_a_lock(
    db: AsyncSession, task: asyncio.Task[object]
) -> None:
    """Returns once some connection to the test database is waiting for a lock, which is
    what fixes the order of the two sides of a race without guessing at timings."""
    factory = async_sessionmaker(db.bind)
    async with asyncio.timeout(10):
        while True:
            assert not task.done(), "finished without waiting for the lock"
            # A new transaction each time: the statistics view is frozen within one.
            async with factory() as observer:
                waiting = (
                    await observer.execute(
                        text(
                            "SELECT count(*) FROM pg_stat_activity"
                            " WHERE datname = current_database()"
                            " AND wait_event_type = 'Lock'"
                        )
                    )
                ).scalar_one()
            if waiting:
                return
            await asyncio.sleep(0.01)


async def test_an_upload_that_locks_the_content_first_keeps_it(
    db_session, _storage_settings
):
    content = await _unreferenced(db_session)
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)

    async with factory() as uploader:
        stored = await _generated(uploader, name="again.pdf")
        assert stored.written is None and stored.file.stored_file_id == content.id

        release = asyncio.create_task(
            storage.release_stored_content(db_session, content.id)
        )
        await _wait_until_blocked_on_a_lock(db_session, release)
        await uploader.commit()
        await release

    assert await _count(db_session, StoredFile) == 1
    assert storage.resolve_storage_path(content.bucket_key).read_bytes() == PDF


async def test_an_upload_that_loses_to_a_deletion_stores_the_content_again(
    db_session, _storage_settings
):
    content = await _unreferenced(db_session)
    await _admin(db_session)
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)

    async with factory() as deleter, factory() as uploader:
        # The first half of a release, held open just before its commit.
        await deleter.execute(
            select(StoredFile.id).where(StoredFile.id == content.id).with_for_update()
        )
        upload = asyncio.create_task(_generated(uploader, name="again.pdf"))
        await _wait_until_blocked_on_a_lock(db_session, upload)
        await deleter.execute(delete(StoredFile).where(StoredFile.id == content.id))
        await deleter.commit()

        stored = await upload
        await uploader.commit()

    assert stored.written is not None
    assert stored.file.stored_file_id != content.id
    assert stored.written.read_bytes() == PDF
    assert await _count(db_session, StoredFile) == 1


async def test_the_last_two_attachments_removed_at_once_leave_nothing(
    db_session, _storage_settings
):
    first = await _generated(db_session)
    second = await _generated(db_session, name="INV-2.pdf")
    await db_session.commit()
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    both_deleted = asyncio.Barrier(2)

    async def remove(file_id: uuid.UUID) -> None:
        async with factory() as session:
            await session.execute(delete(File).where(File.id == file_id))
            # Neither commits until both have deleted their row, so each removal
            # really does overlap the other.
            await both_deleted.wait()
            await session.commit()
            await storage.release_stored_content(session, first.file.stored_file_id)

    async with asyncio.timeout(10):
        await asyncio.gather(remove(first.file.id), remove(second.file.id))

    assert await _count(db_session, StoredFile) == 0
    assert _stored_files_on_disk(_storage_settings) == []
