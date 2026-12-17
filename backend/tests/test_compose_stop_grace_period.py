"""On `docker stop` the entrypoint gives uvicorn some seconds to finish the requests in flight,
but Docker kills the container after its own grace period, 10 s unless the compose file says
otherwise. The two numbers live in different files, and a shorter grace period silently cuts the
drain short."""

import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
ENTRYPOINT = REPO_ROOT / "docker" / "entrypoint.sh"
COMPOSE_FILES = [
    REPO_ROOT / "docker-compose.yml",
    *sorted((REPO_ROOT / "docker" / "examples").glob("*/docker-compose.yml")),
]


def _drain_seconds() -> int:
    found = re.findall(r"--timeout-graceful-shutdown (\d+)", ENTRYPOINT.read_text())
    assert len(found) == 1, "expected exactly one graceful shutdown timeout"
    return int(found[0])


def _app_service(compose: Path) -> str:
    # From the `app:` key to the next key at the same or a shallower indentation.
    found = re.search(
        r"^  app:\n(.*?)(?=^ {0,2}\S)", compose.read_text(), re.MULTILINE | re.DOTALL
    )
    assert found, f"no app service in {compose}"
    return found[1]


def test_every_shipped_compose_file_is_checked() -> None:
    assert len(COMPOSE_FILES) >= 4


@pytest.mark.parametrize(
    "compose", COMPOSE_FILES, ids=lambda path: str(path.relative_to(REPO_ROOT))
)
def test_the_app_is_given_time_to_drain(compose: Path) -> None:
    found = re.search(
        r"^    stop_grace_period: (\d+)s$", _app_service(compose), re.MULTILINE
    )
    assert found, "the app service sets no stop_grace_period, so Docker allows 10 s"
    assert int(found[1]) > _drain_seconds()
