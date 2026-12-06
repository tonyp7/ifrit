from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Minimum signing-key size in bytes per HMAC algorithm: the hash output size, below which
# the key is weaker than the hash it feeds (RFC 7518, section 3.2).
_MIN_JWT_SECRET_BYTES = {"HS256": 32, "HS384": 48, "HS512": 64}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # No default: every field below must come from .env/the real environment, not
    # a value baked into source. For the secrets (jwt_secret_key,
    # seed_admin_password) this is a real security fix: a hardcoded fallback there
    # would mean a deployment that forgets to set the env var silently runs with a
    # value published in this repo's own .env.example, rather than failing to
    # start. A present but too-short jwt_secret_key fails startup as well (see
    # _check_jwt_secret_length). For the rest it's for consistency: no field
    # should look configurable via .env while actually tolerating being unset.
    # Local dev is unaffected: .env already sets all of these explicitly.
    #
    # No test_database_url here, deliberately: nothing about the deployed app
    # ever reads a test database URL, only the test suite does: see
    # tests/conftest.py's _test_database_url(), which derives it from
    # database_url instead of needing a config field of its own.
    database_url: str

    jwt_secret_key: str
    # HMAC family only: the key is a shared secret, so an asymmetric name here (RS256,
    # ES256) would misread it as a PEM key. Anything else fails at startup.
    jwt_algorithm: Literal["HS256", "HS384", "HS512"]
    access_token_expire_minutes: int
    refresh_token_expire_minutes: int

    cors_origins: list[str]
    # Cookies must be Secure (HTTPS-only) in production; disabled by default for local
    # http:// dev. Set COOKIE_SECURE=true wherever the app is served over TLS.
    cookie_secure: bool = False

    seed_admin_email: str
    seed_admin_password: str

    # Root directory for uploaded file content (never served statically) and the
    # per-file size cap. The proxy's request-body limit (docker/nginx.conf's
    # client_max_body_size) is configured separately, slightly above this, and must
    # be changed together with it: nothing keeps the two in sync automatically.
    storage_root: Path
    max_upload_bytes: int

    @model_validator(mode="after")
    def _check_jwt_secret_length(self) -> Settings:
        # Length only, on purpose: no list of known placeholder strings to maintain. The
        # example env files ship a placeholder shorter than any minimum, so copying one
        # unedited fails here. There is deliberately no switch to skip this check.
        minimum = _MIN_JWT_SECRET_BYTES[self.jwt_algorithm]
        if len(self.jwt_secret_key.encode()) < minimum:
            raise ValueError(
                f"JWT_SECRET_KEY must be at least {minimum} bytes for {self.jwt_algorithm}; "
                "generate one with `openssl rand -hex 32`"
            )
        return self


# Every field is read from the environment, and deliberately has no default.
settings = Settings()
