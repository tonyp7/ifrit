import asyncio
import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.router import api_router
from app.core.body_limit import RequestBodyLimitMiddleware
from app.core.config import settings
from app.core.db import async_session_factory
from app.pdf.runner import check_engine

logger = logging.getLogger(__name__)

# How long the readiness check waits for the database. Without it, a hung database would hold
# the caller for as long as the pool waits for a connection or the driver waits to connect.
READINESS_TIMEOUT_SECONDS = 2.0

# Checks that missed their deadline and are still closing their connection. The event loop only
# holds weak references to tasks, so without this one could be collected before it finishes.
_abandoned_checks: set[asyncio.Task[None]] = set()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
    # Warns when the PDF converter is missing; the application runs without it.
    await check_engine()
    yield


app = FastAPI(title="Ifrit API", lifespan=lifespan)

app.add_middleware(RequestBodyLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


async def _query_database() -> None:
    async with async_session_factory() as session:
        await session.execute(text("SELECT 1"))


def _forget_abandoned_check(check: asyncio.Task[None]) -> None:
    _abandoned_checks.discard(check)
    if not check.cancelled():
        # Its failure was already reported as a timeout; reading it keeps asyncio from
        # logging it a second time as never retrieved.
        check.exception()


async def _check_database() -> None:
    check = asyncio.create_task(_query_database())
    try:
        # One deadline for everything: waiting for a pooled connection, connecting, querying.
        # Not `asyncio.timeout`, which waits for the cancelled work to unwind: closing a
        # connection to a frozen server takes seconds more, and the answer would wait for it.
        done, _ = await asyncio.wait({check}, timeout=READINESS_TIMEOUT_SECONDS)
    finally:
        if not check.done():
            check.cancel()
            _abandoned_checks.add(check)
            check.add_done_callback(_forget_abandoned_check)
    if not done:
        raise TimeoutError(
            f"The database did not answer within {READINESS_TIMEOUT_SECONDS} seconds"
        )
    check.result()


# Separate from /api/health, which the container's health check calls: some orchestrators and
# proxies restart or stop routing to an unhealthy container, and neither helps when it is the
# database that is down. This one is for monitoring.
@app.get(
    "/api/ready",
    responses={status.HTTP_503_SERVICE_UNAVAILABLE: {"description": "Not ready"}},
)
async def ready() -> JSONResponse:
    try:
        await _check_database()
    except Exception:
        # The cause is only logged: the endpoint is public, and driver errors name the
        # database host and user.
        logger.warning("Readiness check failed", exc_info=True)
        return JSONResponse(
            {"status": "unavailable"}, status_code=status.HTTP_503_SERVICE_UNAVAILABLE
        )
    return JSONResponse({"status": "ready"})
