"""The container's nginx gives the invoice issue route a longer read timeout than its 60 s
default, because an issue can wait for another one and then convert its PDF. The setting lives
in docker/nginx.conf, matched by a regex on the path: renaming the route, or raising the
converter's limits, would silently bring back a 504 for an invoice that is still being issued."""

import re
import uuid
from pathlib import Path

from app.main import app
from app.pdf import runner

REPO_ROOT = Path(__file__).resolve().parents[2]
NGINX_CONF = REPO_ROOT / "docker" / "nginx.conf"
# Room for the database work and storing the PDF around the wait and the conversion.
MARGIN_SECONDS = 10


def _long_timeout_location() -> tuple[re.Pattern[str], int]:
    text = NGINX_CONF.read_text()
    found = re.findall(
        r"location ~ (\S+) \{[^}]*?proxy_read_timeout (\d+)s;", text, re.DOTALL
    )
    assert len(found) == 1, "expected exactly one regex location with a read timeout"
    pattern, seconds = found[0]
    return re.compile(pattern), int(seconds)


def _concrete(path: str) -> str:
    return re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)


def test_the_issue_route_gets_the_long_timeout() -> None:
    pattern, _ = _long_timeout_location()
    issue = app.url_path_for("issue_invoice", invoice_id=str(uuid.uuid4()))
    assert pattern.search(issue)


def test_no_other_route_gets_it() -> None:
    pattern, _ = _long_timeout_location()
    issue = app.url_path_for("issue_invoice", invoice_id="{invoice_id}")
    others = [path for path in app.openapi()["paths"] if path != issue]
    # The issue preview sits right beside it and must keep the default.
    assert "/api/invoices/{invoice_id}/issue-preview" in others
    assert [path for path in others if pattern.search(_concrete(path))] == []


def test_the_timeout_covers_the_longest_issue() -> None:
    _, seconds = _long_timeout_location()
    longest = runner.SLOT_WAIT_SECONDS + runner.TIMEOUT_SECONDS + MARGIN_SECONDS
    assert seconds >= longest
