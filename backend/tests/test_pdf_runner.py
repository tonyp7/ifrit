import asyncio
import stat
from pathlib import Path

import pytest

from app.pdf import runner
from app.pdf.errors import ConverterBusyError, PdfEngineError
from tests.pdf_helpers import install_fake_soffice


@pytest.fixture
def fake(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    return install_fake_soffice(tmp_path, monkeypatch)


def _leftovers(fake) -> list[Path]:
    return list(fake.scratch.glob("ifrit-pdf-*"))


async def test_a_conversion_returns_the_pdf_and_removes_its_scratch_directory(
    fake,
) -> None:
    fake("ok")
    assert await runner.convert_to_pdf(b"odt") == b"%PDF-1.7 fake"
    assert _leftovers(fake) == []


async def test_the_scratch_directory_is_private(
    fake, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake("ok")
    seen: list[int] = []
    real = runner.asyncio.create_subprocess_exec

    async def spy(*args, **kwargs):
        directory = next(fake.scratch.glob("ifrit-pdf-*"))
        seen.append(stat.S_IMODE(directory.stat().st_mode))
        return await real(*args, **kwargs)

    monkeypatch.setattr(runner.asyncio, "create_subprocess_exec", spy)
    await runner.convert_to_pdf(b"odt")
    assert seen == [0o700]


async def test_profiles_are_seeded_with_macros_disabled(fake) -> None:
    fake("ok")
    await runner.convert_to_pdf(b"odt")
    settings = next(fake.profiles.glob("profile-*/user/registrymodifications.xcu"))
    text = settings.read_text()
    assert "MacroSecurityLevel" in text and "DisableMacrosExecution" in text


async def test_a_failing_conversion_raises_and_cleans_up(
    fake, caplog: pytest.LogCaptureFixture
) -> None:
    fake("fail")
    with pytest.raises(PdfEngineError) as raised:
        await runner.convert_to_pdf(b"odt")
    assert "boom" not in str(raised.value)
    assert "boom" in caplog.text
    assert _leftovers(fake) == []


async def test_a_conversion_that_leaves_no_file_raises(fake) -> None:
    fake("nofile")
    with pytest.raises(PdfEngineError):
        await runner.convert_to_pdf(b"odt")
    assert _leftovers(fake) == []


async def test_a_conversion_past_the_limit_is_stopped(
    fake, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake("sleep")
    monkeypatch.setattr(runner, "TIMEOUT_SECONDS", 1)
    with pytest.raises(PdfEngineError, match="too long"):
        await runner.convert_to_pdf(b"odt")
    assert _leftovers(fake) == []
    # The slot came back: the next conversion is not stuck behind the stopped one.
    fake("ok")
    assert await runner.convert_to_pdf(b"odt") == b"%PDF-1.7 fake"


async def test_a_missing_converter_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(runner, "soffice_path", lambda: None)
    with pytest.raises(PdfEngineError):
        await runner.convert_to_pdf(b"odt")


async def test_conversions_outside_an_issue_share_one_slot(
    fake, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake("ok")
    running = 0
    peak = 0
    real = runner.asyncio.create_subprocess_exec

    async def counting(*args, **kwargs):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.05)
        try:
            return await real(*args, **kwargs)
        finally:
            running -= 1

    monkeypatch.setattr(runner.asyncio, "create_subprocess_exec", counting)
    await asyncio.gather(*(runner.convert_to_pdf(b"odt") for _ in range(6)))
    # The other slot is kept for issuing.
    assert peak == 1


def test_the_slot_wait_is_a_little_longer_than_a_conversion() -> None:
    assert runner.SLOT_WAIT_SECONDS == runner.TIMEOUT_SECONDS + 5


async def _profiles_used(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    used: list[str] = []
    real = runner.asyncio.create_subprocess_exec

    async def spy(*args, **kwargs):
        used.append(next(a for a in args if a.startswith("-env:UserInstallation=")))
        return await real(*args, **kwargs)

    monkeypatch.setattr(runner.asyncio, "create_subprocess_exec", spy)
    return used


async def test_a_conversion_inside_the_issue_slot_uses_its_profile(
    fake, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake("ok")
    used = await _profiles_used(monkeypatch)
    async with runner.issue_slot():
        await runner.convert_to_pdf(b"odt")
    await runner.convert_to_pdf(b"odt")
    assert used[0].endswith("/profile-0")
    assert used[1].endswith("/profile-1")


async def test_a_preview_does_not_wait_for_an_issue(fake) -> None:
    fake("slow")

    async def issue() -> None:
        async with runner.issue_slot():
            await runner.convert_to_pdf(b"odt")

    issuing = asyncio.create_task(issue())
    await asyncio.sleep(0.2)
    fake("ok")
    # The issue's converter is still running (about 1 s); the preview is not queued behind it.
    assert await asyncio.wait_for(runner.convert_to_pdf(b"odt"), 0.7)
    assert not issuing.done()
    await issuing


async def test_an_issue_does_not_wait_for_previews(fake) -> None:
    fake("slow")
    previews = [asyncio.create_task(runner.convert_to_pdf(b"odt")) for _ in range(3)]
    await asyncio.sleep(0.2)
    fake("ok")

    async def issue() -> bytes:
        async with runner.issue_slot():
            return await runner.convert_to_pdf(b"odt")

    assert await asyncio.wait_for(issue(), 0.7)
    assert not all(p.done() for p in previews)
    await asyncio.gather(*previews)


async def test_a_second_issue_gives_up_after_the_slot_wait(
    fake, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake("ok")
    monkeypatch.setattr(runner, "SLOT_WAIT_SECONDS", 0.2)
    async with runner.issue_slot():
        with pytest.raises(ConverterBusyError):
            async with runner.issue_slot():
                pass
    # Once the first one is done, the slot is free again.
    async with runner.issue_slot():
        assert await runner.convert_to_pdf(b"odt") == b"%PDF-1.7 fake"


async def test_a_second_issue_waits_for_the_first_within_the_limit(fake) -> None:
    fake("ok")
    order: list[str] = []

    async def issue(name: str, hold: float) -> None:
        async with runner.issue_slot():
            order.append(f"{name} in")
            await asyncio.sleep(hold)
            order.append(f"{name} out")

    await asyncio.gather(issue("first", 0.3), issue("second", 0))
    assert order == ["first in", "first out", "second in", "second out"]


async def test_the_start_up_check_warns_without_the_converter(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(runner, "soffice_path", lambda: None)
    assert await runner.check_engine() is False
    assert "not installed" in caplog.text


async def test_the_start_up_check_passes_with_a_working_converter(fake) -> None:
    fake("version")
    assert await runner.check_engine() is True


async def test_a_profile_in_use_by_another_process_is_waited_for(fake) -> None:
    import fcntl
    import os

    fake("ok")
    # Another process holds both profiles: stand in for it with locks taken here.
    held = []
    for slot in range(runner.SLOTS):
        profile = fake.profiles / f"profile-{slot}"
        await asyncio.to_thread(runner._seed_profile, profile)
        fd = os.open(profile / ".lock", os.O_CREAT | os.O_RDWR, 0o600)
        fcntl.flock(fd, fcntl.LOCK_EX)
        held.append(fd)
    task = asyncio.create_task(runner.convert_to_pdf(b"odt"))
    try:
        await asyncio.sleep(0.4)
        assert not task.done()
    finally:
        for fd in held:
            fcntl.flock(fd, fcntl.LOCK_UN)
            os.close(fd)
    assert await asyncio.wait_for(task, 10) == b"%PDF-1.7 fake"


async def test_an_issue_gives_up_on_a_profile_another_process_keeps(
    fake, monkeypatch: pytest.MonkeyPatch
) -> None:
    import fcntl
    import os

    fake("ok")
    monkeypatch.setattr(runner, "SLOT_WAIT_SECONDS", 0.3)
    profile = fake.profiles / f"profile-{runner.ISSUE_SLOT}"
    await asyncio.to_thread(runner._seed_profile, profile)
    fd = os.open(profile / ".lock", os.O_CREAT | os.O_RDWR, 0o600)
    fcntl.flock(fd, fcntl.LOCK_EX)
    try:
        with pytest.raises(ConverterBusyError):
            async with asyncio.timeout(5):
                async with runner.issue_slot():
                    pass
    finally:
        fcntl.flock(fd, fcntl.LOCK_UN)
        os.close(fd)
    # The slot was handed back when the wait ran out.
    async with runner.issue_slot():
        assert await runner.convert_to_pdf(b"odt") == b"%PDF-1.7 fake"
