"""/api/health says the process can answer, /api/ready says it can also reach its database."""

import asyncio
import logging
from collections.abc import AsyncGenerator
from types import TracebackType
from typing import Self

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app import main
from tests.conftest import _test_database_url

READY = {"status": "ready"}
UNAVAILABLE = {"status": "unavailable"}
SHORT_TIMEOUT_SECONDS = 0.2
# Far below the pool's and the driver's own timeouts, so passing proves ours is the one that fired.
MAX_WAIT_SECONDS = 5


class _FailingSession:
    def __init__(self, error: Exception) -> None:
        self._error = error

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        return None

    async def execute(self, *_: object) -> None:
        raise self._error


class _HangingSession(_FailingSession):
    def __init__(self) -> None:
        super().__init__(AssertionError("never raised"))

    async def __aenter__(self) -> Self:
        await asyncio.Event().wait()
        return self


class _SlowToCloseSession(_FailingSession):
    """Hangs on the query, then hangs again while being closed: what a connection to a frozen
    server does when it is cancelled."""

    def __init__(self, released: asyncio.Event) -> None:
        super().__init__(AssertionError("never raised"))
        self._released = released

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        await self._released.wait()

    async def execute(self, *_: object) -> None:
        await asyncio.Event().wait()


@pytest_asyncio.fixture
async def anonymous() -> AsyncGenerator[AsyncClient]:
    transport = ASGITransport(app=main.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


@pytest_asyncio.fixture
async def engine(db_session: AsyncSession) -> AsyncGenerator[AsyncEngine]:
    # One connection and no overflow, so a test can exhaust the pool by holding it.
    test_engine = create_async_engine(_test_database_url(), pool_size=1, max_overflow=0)
    try:
        yield test_engine
    finally:
        await test_engine.dispose()


def _use_failing_database(monkeypatch: pytest.MonkeyPatch, error: Exception) -> None:
    monkeypatch.setattr(main, "async_session_factory", lambda: _FailingSession(error))


async def test_ready_when_the_database_answers(
    anonymous: AsyncClient, engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "async_session_factory", async_sessionmaker(engine))
    response = await anonymous.get("/api/ready")
    assert (response.status_code, response.json()) == (200, READY)


@pytest.mark.parametrize(
    "error",
    [ConnectionRefusedError("refused"), OSError("no route"), RuntimeError("query")],
)
async def test_unavailable_when_the_database_fails(
    anonymous: AsyncClient, monkeypatch: pytest.MonkeyPatch, error: Exception
) -> None:
    _use_failing_database(monkeypatch, error)
    response = await anonymous.get("/api/ready")
    assert (response.status_code, response.json()) == (503, UNAVAILABLE)


async def test_unavailable_when_the_database_hangs(
    anonymous: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "READINESS_TIMEOUT_SECONDS", SHORT_TIMEOUT_SECONDS)
    monkeypatch.setattr(main, "async_session_factory", _HangingSession)
    async with asyncio.timeout(MAX_WAIT_SECONDS):
        response = await anonymous.get("/api/ready")
    assert (response.status_code, response.json()) == (503, UNAVAILABLE)


async def test_the_answer_does_not_wait_for_the_connection_to_close(
    anonymous: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    released = asyncio.Event()
    monkeypatch.setattr(main, "READINESS_TIMEOUT_SECONDS", SHORT_TIMEOUT_SECONDS)
    monkeypatch.setattr(
        main, "async_session_factory", lambda: _SlowToCloseSession(released)
    )
    request = asyncio.create_task(anonymous.get("/api/ready"))
    done, _ = await asyncio.wait({request}, timeout=MAX_WAIT_SECONDS)
    # Before asserting, so a request stuck in the close can finish either way.
    released.set()
    response = await request
    assert done, "the response was held back until the connection had closed"
    assert (response.status_code, response.json()) == (503, UNAVAILABLE)


async def test_unavailable_when_no_connection_can_be_obtained(
    anonymous: AsyncClient, engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "READINESS_TIMEOUT_SECONDS", SHORT_TIMEOUT_SECONDS)
    monkeypatch.setattr(main, "async_session_factory", async_sessionmaker(engine))
    async with engine.connect() as held:
        await held.execute(text("SELECT 1"))
        async with asyncio.timeout(MAX_WAIT_SECONDS):
            response = await anonymous.get("/api/ready")
    assert (response.status_code, response.json()) == (503, UNAVAILABLE)


async def test_the_cause_is_logged_and_not_returned(
    anonymous: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    cause = "could not connect to db.internal.example:5432"
    _use_failing_database(monkeypatch, OSError(cause))
    with caplog.at_level(logging.WARNING, logger=main.logger.name):
        response = await anonymous.get("/api/ready")
    assert response.content == b'{"status":"unavailable"}'
    assert cause in caplog.text


async def test_ready_again_once_the_database_is_back(
    anonymous: AsyncClient, engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    with monkeypatch.context() as outage:
        _use_failing_database(outage, ConnectionRefusedError("refused"))
        assert (await anonymous.get("/api/ready")).status_code == 503
    monkeypatch.setattr(main, "async_session_factory", async_sessionmaker(engine))
    assert (await anonymous.get("/api/ready")).status_code == 200


async def test_health_does_not_depend_on_the_database(
    anonymous: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _use_failing_database(monkeypatch, ConnectionRefusedError("refused"))
    response = await anonymous.get("/api/health")
    assert (response.status_code, response.json()) == (200, {"status": "ok"})
