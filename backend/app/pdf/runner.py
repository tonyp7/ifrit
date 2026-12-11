"""Converts a filled ODT file to PDF with a headless LibreOffice.

LibreOffice allows one process per user profile and starts slowly with a fresh one, so two
profile directories are kept, each a slot that one conversion holds at a time; that also caps how
many conversions run at once, and so the memory they use.

One slot is reserved for issuing invoices and the other is shared by everything else (draft
PDFs, template checks). Issues have to take turns anyway: the second invoice's number depends on
whether the first one is committed, and the number is printed on its PDF. A reserved slot makes
issuers queue here, before they lock anything in the database, and keeps a burst of previews from
delaying an issue, or an issue from delaying a preview."""

import asyncio
import contextlib
import fcntl
import logging
import os
import shutil
import signal
import tempfile
import weakref
from collections.abc import AsyncGenerator
from contextvars import ContextVar
from pathlib import Path

from app.pdf.errors import (
    ConverterBusyError,
    PdfEngineError,
    PdfEngineNotInstalledError,
)

logger = logging.getLogger(__name__)

ISSUE_SLOT = 0
SHARED_SLOT = 1
SLOTS = 2
# A one-page invoice converts in well under a second on a desktop and in about 10 s the first
# time on a quarter of a slow core (a fresh profile is the slow case): 30 s leaves room for that.
TIMEOUT_SECONDS = 30
# How long an issue waits for the issue slot: a little more than one conversion can take, so the
# wait only runs out when the issue ahead of it is stuck, not merely slow.
SLOT_WAIT_SECONDS = TIMEOUT_SECONDS + 5
# How often a profile held by another process is tried again.
_LOCK_RETRY_SECONDS = 0.1
VERSION_TIMEOUT_SECONDS = 5
# Where the profiles live, next to the scratch directories: all under the system temporary
# folder, which the container clears on restart.
PROFILE_ROOT = Path(tempfile.gettempdir()) / "ifrit-lo"

# Macros off at the strictest level and no prompt about updating links, set in each profile
# before its first start so a document can never run code or fetch anything on its own.
_PROFILE_SETTINGS = """<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
</oor:items>
"""

_queues: weakref.WeakKeyDictionary[
    asyncio.AbstractEventLoop, tuple[asyncio.Queue[int], ...]
] = weakref.WeakKeyDictionary()

# The profile of the issue slot while the current task holds it, so the conversion made inside
# `issue_slot()` uses it instead of queueing for the shared slot. A context variable belongs to
# the task that set it: a preview running beside the issue never sees it.
_held_profile: ContextVar[Path | None] = ContextVar("held_profile", default=None)


def soffice_path() -> str | None:
    return shutil.which("soffice") or shutil.which("libreoffice")


def _slot_queue(slot: int) -> asyncio.Queue[int]:
    # One queue per slot and per event loop: a queue binds to the loop that first waits on it.
    loop = asyncio.get_running_loop()
    queues = _queues.get(loop)
    if queues is None:
        queues = tuple(asyncio.Queue() for _ in range(SLOTS))
        for number, queue in enumerate(queues):
            queue.put_nowait(number)
        _queues[loop] = queues
    return queues[slot]


@contextlib.asynccontextmanager
async def _slot(slot: int, wait: float | None = None) -> AsyncGenerator[Path]:
    """Holds `slot` until the block ends. With `wait`, gives up after that many seconds with
    ConverterBusyError; without it, waits as long as it takes."""
    loop = asyncio.get_running_loop()
    deadline = None if wait is None else loop.time() + wait
    queue = _slot_queue(slot)
    try:
        await asyncio.wait_for(queue.get(), wait)
    except TimeoutError:
        raise ConverterBusyError("No converter slot became free in time") from None
    lock_fd: int | None = None
    try:
        profile = PROFILE_ROOT / f"profile-{slot}"
        await asyncio.to_thread(_seed_profile, profile)
        # The queue only serialises this process. LibreOffice allows one process per profile,
        # so another process of the application (a second worker, a parallel test run) using the
        # same directory must wait too: a lock on a file in the profile does that, across
        # processes, and is released by the operating system if this one dies.
        lock_fd = await _lock_profile(profile, deadline)
        yield profile
    finally:
        if lock_fd is not None:
            await asyncio.to_thread(_unlock_profile, lock_fd)
        queue.put_nowait(slot)


@contextlib.asynccontextmanager
async def issue_slot() -> AsyncGenerator[None]:
    """Holds the slot reserved for issuing until the block ends; a conversion made inside the
    block uses it. Waits at most SLOT_WAIT_SECONDS for it, then raises ConverterBusyError."""
    async with _slot(ISSUE_SLOT, SLOT_WAIT_SECONDS) as profile:
        token = _held_profile.set(profile)
        try:
            yield
        finally:
            _held_profile.reset(token)


async def _lock_profile(profile: Path, deadline: float | None) -> int:
    # Tried without blocking and retried, rather than a blocking lock in a thread: a thread
    # blocked in flock cannot be stopped, so the wait could never end at the deadline.
    loop = asyncio.get_running_loop()
    fd = os.open(profile / ".lock", os.O_CREAT | os.O_RDWR, 0o600)
    try:
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return fd
            except BlockingIOError:
                if deadline is not None and loop.time() >= deadline:
                    raise ConverterBusyError(
                        "The converter profile stayed in use by another process"
                    ) from None
                await asyncio.sleep(_LOCK_RETRY_SECONDS)
    except BaseException:
        os.close(fd)
        raise


def _unlock_profile(fd: int) -> None:
    try:
        fcntl.flock(fd, fcntl.LOCK_UN)
    finally:
        os.close(fd)


def _seed_profile(profile: Path) -> None:
    settings = profile / "user" / "registrymodifications.xcu"
    if settings.exists():
        return
    PROFILE_ROOT.mkdir(mode=0o700, exist_ok=True)
    settings.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    settings.write_text(_PROFILE_SETTINGS, encoding="utf-8")


async def _kill(process: asyncio.subprocess.Process) -> None:
    # The converter starts helper processes of its own, so the whole group goes.
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(process.pid, signal.SIGKILL)
    with contextlib.suppress(ProcessLookupError):
        process.kill()
    await process.wait()


async def convert_to_pdf(odt: bytes) -> bytes:
    """The PDF of an ODT file. Raises PdfEngineError for anything that stops it from
    producing one; the cause is logged and never carried in the error."""
    binary = soffice_path()
    if binary is None:
        logger.error("LibreOffice is not installed: cannot make an invoice PDF")
        raise PdfEngineNotInstalledError("The PDF engine is not available")

    # mkdtemp creates the directory with mode 0700: the file written in it is not readable
    # by other users of the machine.
    scratch = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix="ifrit-pdf-"))
    try:
        source = scratch / "invoice.odt"
        await asyncio.to_thread(source.write_bytes, odt)
        held = _held_profile.get()
        async with (
            contextlib.nullcontext(held) if held is not None else _slot(SHARED_SLOT)
        ) as profile:
            process = await asyncio.create_subprocess_exec(
                binary,
                "--headless",
                "--norestore",
                "--nolockcheck",
                "--nodefault",
                "--nologo",
                f"-env:UserInstallation={profile.as_uri()}",
                "--convert-to",
                "pdf",
                "--outdir",
                str(scratch),
                str(source),
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                start_new_session=True,
            )
            try:
                _, stderr = await asyncio.wait_for(
                    process.communicate(), timeout=TIMEOUT_SECONDS
                )
            except TimeoutError:
                await _kill(process)
                logger.error(
                    "LibreOffice took more than %s s and was stopped", TIMEOUT_SECONDS
                )
                raise PdfEngineError("The PDF engine took too long") from None
            except BaseException:
                await _kill(process)
                raise
        result = scratch / "invoice.pdf"
        if process.returncode != 0 or not await asyncio.to_thread(result.is_file):
            logger.error(
                "LibreOffice failed (exit %s): %s",
                process.returncode,
                stderr.decode("utf-8", "replace")[:2000],
            )
            raise PdfEngineError("The PDF engine could not make the PDF")
        return await asyncio.to_thread(result.read_bytes)
    finally:
        await asyncio.to_thread(shutil.rmtree, scratch, True)


async def check_engine() -> bool:
    """Logs a warning when the converter cannot be started. Never raises: the application
    runs without it, and only the PDF features answer 503."""
    binary = soffice_path()
    if binary is None:
        logger.warning(
            "LibreOffice is not installed: invoice PDFs will not be available"
        )
        return False
    try:
        process = await asyncio.create_subprocess_exec(
            binary,
            "--version",
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            start_new_session=True,
        )
        try:
            await asyncio.wait_for(
                process.communicate(), timeout=VERSION_TIMEOUT_SECONDS
            )
        except TimeoutError:
            await _kill(process)
            logger.warning(
                "LibreOffice did not answer --version: invoice PDFs may fail"
            )
            return False
    except OSError:
        logger.warning(
            "LibreOffice could not be started: invoice PDFs will not be available"
        )
        return False
    if process.returncode != 0:
        logger.warning("LibreOffice --version failed: invoice PDFs may fail")
        return False
    return True
