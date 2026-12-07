"""The login limit behind a reverse proxy.

Two proxies sit in front of the application: the one on the host, and the nginx inside the
container. Each appends the address it was called from to X-Forwarded-For, and uvicorn
decides which of those to believe from FORWARDED_ALLOW_IPS. The compose files set that
variable, so these tests read it from them: a wrong value there silently puts every visitor
into one login bucket.
"""

import logging
import re
from collections.abc import AsyncGenerator, Awaitable, Callable
from pathlib import Path
from typing import Any, cast

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.db import get_db
from app.main import app

REPO_ROOT = Path(__file__).resolve().parents[2]
BEHIND_NGINX = [
    "docker/examples/nginx-ifrit-database/docker-compose.yml",
    "docker/examples/nginx-ifrit-database-pgadmin/docker-compose.yml",
]
DIRECT = [
    "docker-compose.yml",
    "docker/examples/local-docker-compose/docker-compose.yml",
]
# What the container's nginx sees when the proxy on the host connects through Docker.
GATEWAY = "172.19.0.1"
_LINE = re.compile(
    r'^\s+FORWARDED_ALLOW_IPS: "(127\.0\.0\.1,)\$\{FORWARDED_ALLOW_IPS:-([^}]*)\}"$',
    re.MULTILINE,
)


def _trusted(compose_file: str, setting: str = "") -> str:
    """The value the container gets from this compose file when .env holds `setting`."""
    match = _LINE.search((REPO_ROOT / compose_file).read_text())
    assert match, f"{compose_file} must pass FORWARDED_ALLOW_IPS with 127.0.0.1 first"
    own_nginx, fallback = match.groups()
    return own_nginx + (setting or fallback)


def _both_proxies(visitor: str, sent_by_visitor: str | None = None) -> str:
    chain = [sent_by_visitor] if sent_by_visitor else []
    return ", ".join([*chain, visitor, GATEWAY])


@pytest.fixture
async def through_proxies(
    db_session: AsyncSession,
) -> AsyncGenerator[Callable[[str, str], Awaitable[int]]]:
    """Signs in with a wrong password, as the container's nginx would pass it on."""

    async def override_get_db() -> AsyncGenerator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    clients: list[AsyncClient] = []

    async def attempt(trusted: str, forwarded_for: str) -> int:
        # uvicorn and httpx each describe an ASGI application with their own types.
        proxied = cast(Any, ProxyHeadersMiddleware(cast(Any, app), trusted))
        transport = ASGITransport(app=proxied, client=("127.0.0.1", 50000))
        client = AsyncClient(transport=transport, base_url="http://test")
        clients.append(client)
        response = await client.post(
            "/api/auth/login",
            json={"email": "nobody@example.com", "password": "wrong"},
            headers={"X-Forwarded-For": forwarded_for},
        )
        return response.status_code

    try:
        yield attempt
    finally:
        for client in clients:
            await client.aclose()
        app.dependency_overrides.pop(get_db, None)


async def _use_up(attempt, trusted: str, forwarded_for: str) -> None:
    for _ in range(10):
        assert await attempt(trusted, forwarded_for) == 401


@pytest.mark.parametrize("compose_file", BEHIND_NGINX)
async def test_visitors_behind_the_proxy_have_their_own_limit(
    through_proxies, caplog, compose_file
) -> None:
    trusted = _trusted(compose_file)
    await _use_up(through_proxies, trusted, _both_proxies("203.0.113.10"))

    assert await through_proxies(trusted, _both_proxies("203.0.113.10")) == 429
    with caplog.at_level(logging.WARNING):
        assert await through_proxies(trusted, _both_proxies("198.51.100.7")) == 401
    assert "from 198.51.100.7" in caplog.text


async def test_a_forged_address_does_not_get_round_the_limit(through_proxies) -> None:
    trusted = _trusted(BEHIND_NGINX[0])
    for number in range(10):
        forged = _both_proxies("203.0.113.66", sent_by_visitor=f"192.0.2.{number}")
        assert await through_proxies(trusted, forged) == 401

    forged = _both_proxies("203.0.113.66", sent_by_visitor="192.0.2.200")
    assert await through_proxies(trusted, forged) == 429


@pytest.mark.parametrize("compose_file", DIRECT)
async def test_without_a_setting_only_the_containers_own_nginx_is_believed(
    through_proxies, compose_file
) -> None:
    trusted = _trusted(compose_file)
    await _use_up(through_proxies, trusted, _both_proxies("203.0.113.10"))

    # The proxy is not listed, so everything behind it counts as one client.
    assert await through_proxies(trusted, _both_proxies("198.51.100.7")) == 429


@pytest.mark.parametrize("compose_file", DIRECT)
async def test_the_setting_from_the_env_file_is_added(
    through_proxies, compose_file
) -> None:
    trusted = _trusted(compose_file, setting="172.16.0.0/12")
    await _use_up(through_proxies, trusted, _both_proxies("203.0.113.10"))

    assert await through_proxies(trusted, _both_proxies("198.51.100.7")) == 401


def test_the_env_example_covers_docker_networks() -> None:
    example = (REPO_ROOT / ".env.example").read_text()

    assert "\nFORWARDED_ALLOW_IPS=172.16.0.0/12\n" in example
