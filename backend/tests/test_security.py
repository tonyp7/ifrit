import asyncio
import threading
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import jwt
import pytest
from argon2 import Type
from pydantic import ValidationError

from app.auth import security
from app.auth.security import (
    InvalidTokenError,
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.core.config import Settings, settings
from tests.conftest import PRODUCTION_PASSWORD_HASHER


def _claims(**overrides: object) -> dict[str, object]:
    now = datetime.now(UTC)
    claims: dict[str, object] = {
        "iss": "ifrit",
        "sub": str(uuid.uuid4()),
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=5),
    }
    claims.update(overrides)
    return {k: v for k, v in claims.items() if v is not None}


def _encode(claims: dict[str, object], algorithm: str | None = None) -> str:
    return jwt.encode(
        claims, settings.jwt_secret_key, algorithm=algorithm or settings.jwt_algorithm
    )


def test_password_hash_roundtrip() -> None:
    hashed = hash_password("correct-horse-battery-staple")
    assert hashed != "correct-horse-battery-staple"
    assert verify_password("correct-horse-battery-staple", hashed)
    assert not verify_password("wrong-password", hashed)


def test_production_password_hasher_keeps_its_strength() -> None:
    # The suite swaps in a cheap hasher for speed (see conftest); this fails if the app's own
    # parameters weaken, or if that swap ever leaks into the code that ships.
    hasher = PRODUCTION_PASSWORD_HASHER
    assert hasher is not security._password_hasher
    assert hasher.type == Type.ID
    assert hasher._parameters.time_cost == 3
    assert hasher._parameters.memory_cost == 65536
    assert hasher._parameters.parallelism == 4


def test_hashes_verify_across_hasher_parameters() -> None:
    # A hash records its own parameters, so users hashed in production stay valid under the
    # cheap hasher and the other way round.
    strong = PRODUCTION_PASSWORD_HASHER.hash("pw")
    assert verify_password("pw", strong)
    assert PRODUCTION_PASSWORD_HASHER.verify(hash_password("pw"), "pw")


def test_access_token_roundtrip() -> None:
    user_id = uuid.uuid4()
    token = create_access_token(user_id, roles=["administrator"], token_version=3)
    payload = decode_token(token, expected_type="access")
    assert payload["sub"] == str(user_id)
    assert payload["roles"] == ["administrator"]
    assert payload["tv"] == 3


def test_refresh_token_rejected_as_access() -> None:
    user_id = uuid.uuid4()
    token = create_refresh_token(user_id, token_version=0)
    with pytest.raises(InvalidTokenError):
        decode_token(token, expected_type="access")


def test_issued_tokens_carry_issuer() -> None:
    token = create_access_token(uuid.uuid4(), roles=[], token_version=0)
    assert decode_token(token, expected_type="access")["iss"] == "ifrit"


def test_hand_built_valid_claims_decode() -> None:
    # Guards the helpers below: the negative cases must fail for their one mutation only.
    assert decode_token(_encode(_claims()), expected_type="access")["type"] == "access"


def test_token_with_wrong_issuer_rejected() -> None:
    with pytest.raises(InvalidTokenError):
        decode_token(_encode(_claims(iss="someone-else")), expected_type="access")


def test_token_without_issuer_rejected() -> None:
    # What every token issued before the issuer claim was introduced looks like.
    with pytest.raises(InvalidTokenError):
        decode_token(_encode(_claims(iss=None)), expected_type="access")


@pytest.mark.parametrize("claim", ["exp", "iat", "sub", "type"])
def test_token_missing_required_claim_rejected(claim: str) -> None:
    with pytest.raises(InvalidTokenError):
        decode_token(_encode(_claims(**{claim: None})), expected_type="access")


# The forged token is signed with HS512 using the app's own secret, which is sized for the
# configured algorithm, not for HS512's 64-byte recommendation, so PyJWT warns about the key
# length. Signing with an algorithm the app does not use is the point of the test, so the
# warning says nothing about how real tokens are signed.
@pytest.mark.filterwarnings("ignore::jwt.warnings.InsecureKeyLengthWarning")
def test_token_signed_with_other_algorithm_rejected() -> None:
    other = "HS512" if settings.jwt_algorithm != "HS512" else "HS256"
    with pytest.raises(InvalidTokenError):
        decode_token(_encode(_claims(), algorithm=other), expected_type="access")


@pytest.mark.parametrize("algorithm", ["RS256", "ES256", "none", "hs256"])
def test_settings_reject_unsupported_jwt_algorithm(algorithm: str) -> None:
    valid = settings.model_dump()
    with pytest.raises(ValidationError):
        Settings.model_validate({**valid, "jwt_algorithm": algorithm})


_MIN_SECRET_BYTES = {"HS256": 32, "HS384": 48, "HS512": 64}


def _settings_with(secret: str, algorithm: str) -> Settings:
    valid = settings.model_dump()
    return Settings.model_validate(
        {**valid, "jwt_secret_key": secret, "jwt_algorithm": algorithm}
    )


@pytest.mark.parametrize(("algorithm", "minimum"), _MIN_SECRET_BYTES.items())
def test_settings_reject_secret_below_minimum(algorithm: str, minimum: int) -> None:
    with pytest.raises(
        ValidationError, match=f"at least {minimum} bytes for {algorithm}"
    ):
        _settings_with("a" * (minimum - 1), algorithm)


@pytest.mark.parametrize(("algorithm", "minimum"), _MIN_SECRET_BYTES.items())
def test_settings_accept_secret_at_minimum(algorithm: str, minimum: int) -> None:
    assert _settings_with("a" * minimum, algorithm).jwt_secret_key == "a" * minimum


def test_settings_count_secret_length_in_bytes() -> None:
    # 16 two-byte characters are 32 bytes, so they pass; 15 are 30 bytes, so they fail even
    # though a character count alone would say 15 is closer to the limit than it is.
    assert _settings_with("é" * 16, "HS256")
    with pytest.raises(ValidationError):
        _settings_with("é" * 15, "HS256")


_EXAMPLE_ENV_FILES = [
    "../.env.example",
    "../docker/examples/nginx-ifrit-database/.env.example",
    "../docker/examples/nginx-ifrit-database-pgadmin/.env.example",
]


@pytest.mark.parametrize("path", _EXAMPLE_ENV_FILES)
@pytest.mark.parametrize("algorithm", _MIN_SECRET_BYTES)
def test_example_env_placeholder_secret_is_rejected(path: str, algorithm: str) -> None:
    file = Path(__file__).resolve().parent.parent / path
    line = next(
        ln for ln in file.read_text().splitlines() if ln.startswith("JWT_SECRET_KEY=")
    )
    with pytest.raises(ValidationError):
        _settings_with(line.split("=", 1)[1], algorithm)


async def test_async_hashing_runs_off_the_event_loop_thread(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ran_on: list[int] = []

    def spy(password: str) -> str:
        ran_on.append(threading.get_ident())
        return "hash"

    def spy_verify(password: str, hashed: str) -> bool:
        ran_on.append(threading.get_ident())
        return True

    monkeypatch.setattr(security, "hash_password", spy)
    monkeypatch.setattr(security, "verify_password", spy_verify)
    assert await security.hash_password_async("pw") == "hash"
    assert await security.verify_password_async("pw", "hash") is True
    assert len(ran_on) == 2
    assert threading.get_ident() not in ran_on


async def test_at_most_eight_hashes_run_at_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    release = threading.Event()
    lock = threading.Lock()
    running = 0
    peak = 0

    def blocking_hash(password: str) -> str:
        nonlocal running, peak
        with lock:
            running += 1
            peak = max(peak, running)
        release.wait(timeout=10)
        with lock:
            running -= 1
        return "hash"

    monkeypatch.setattr(security, "hash_password", blocking_hash)
    calls = [asyncio.create_task(security.hash_password_async("pw")) for _ in range(9)]
    try:
        # The event loop stays free while the pool is full: this sleep returns on time.
        for _ in range(100):
            await asyncio.sleep(0.02)
            if peak == 8:
                break
        await asyncio.sleep(0.1)
        assert peak == 8
        assert not any(call.done() for call in calls)
    finally:
        release.set()
    assert await asyncio.gather(*calls) == ["hash"] * 9
    assert peak == 8
