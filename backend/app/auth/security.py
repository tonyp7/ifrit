import asyncio
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.core.config import settings

# Argon2id, not bcrypt: bcrypt only uses the first 72 *bytes* of input, which this
# app's 255-character/full-Unicode password allowance can easily exceed: Argon2
# has no such practical limit.
_password_hasher = PasswordHasher()

# Binds tokens to this app: a token minted by another service that happens to share
# the signing secret carries a different (or no) issuer and is rejected on decode.
_ISSUER = "ifrit"


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    try:
        return _password_hasher.verify(hashed_password, password)
    except VerifyMismatchError:
        return False


# Argon2 costs tens of milliseconds of CPU and 64 MiB of memory per call, so the async code
# runs it here instead of on the event loop, where a burst of logins (failed ones cost a full
# hash too) would stall every other request. A pool of its own, not the default one, because
# the default allows dozens of threads: this caps hashing at 8 at a time (about 512 MiB), and
# a ninth caller waits in the queue without blocking the loop. A pool rather than a
# semaphore, since a semaphore binds to one event loop and an executor does not.
_HASHING_WORKERS = 8
_hashing_pool = ThreadPoolExecutor(
    max_workers=_HASHING_WORKERS, thread_name_prefix="password-hashing"
)


async def hash_password_async(password: str) -> str:
    return await asyncio.get_running_loop().run_in_executor(
        _hashing_pool, hash_password, password
    )


async def verify_password_async(password: str, hashed_password: str) -> bool:
    return await asyncio.get_running_loop().run_in_executor(
        _hashing_pool, verify_password, password, hashed_password
    )


def _create_token(
    subject: uuid.UUID,
    token_type: Literal["access", "refresh"],
    expires_delta: timedelta,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "iss": _ISSUER,
        "sub": str(subject),
        "type": token_type,
        "iat": now,
        "exp": now + expires_delta,
    }
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(
        payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm
    )


def create_access_token(
    subject: uuid.UUID, roles: list[str], token_version: int
) -> str:
    return _create_token(
        subject,
        "access",
        timedelta(minutes=settings.access_token_expire_minutes),
        extra_claims={"roles": roles, "tv": token_version},
    )


def create_refresh_token(subject: uuid.UUID, token_version: int) -> str:
    return _create_token(
        subject,
        "refresh",
        timedelta(minutes=settings.refresh_token_expire_minutes),
        extra_claims={"tv": token_version},
    )


class InvalidTokenError(Exception):
    pass


def decode_token(
    token: str, expected_type: Literal["access", "refresh"]
) -> dict[str, Any]:
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            issuer=_ISSUER,
            options={"require": ["exp", "iat", "sub", "type"]},
        )
    except jwt.PyJWTError as err:
        raise InvalidTokenError("Invalid or expired token") from err

    if payload.get("type") != expected_type:
        raise InvalidTokenError("Unexpected token type")

    return payload
