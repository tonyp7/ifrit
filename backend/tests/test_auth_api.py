import logging
import time

import pytest

from app.api import auth as auth_api
from app.schemas.auth import LOGIN_EMAIL_MAX_LENGTH
from app.schemas.user import PASSWORD_MAX_LENGTH
from tests.factories import create_user


async def test_login_success(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    response = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "s3cret-pass"}
    )

    assert response.status_code == 200
    assert response.json()["name_id"] == "jane@example.com"
    assert "access_token" in response.cookies
    assert "refresh_token" in response.cookies


async def test_login_wrong_password(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    response = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "wrong"}
    )

    assert response.status_code == 401


async def test_login_unknown_email(client, db_session) -> None:
    response = await client.post(
        "/api/auth/login", json={"email": "nobody@example.com", "password": "whatever"}
    )

    assert response.status_code == 401


async def test_sso_user_cannot_login_locally(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password=None,
        role_name="consultant",
        is_sso=True,
    )

    response = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "anything"}
    )

    assert response.status_code == 401


async def test_me_requires_auth(client) -> None:
    response = await client.get("/api/auth/me")

    assert response.status_code == 401


async def test_me_with_valid_session(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="manager",
    )

    await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "s3cret-pass"}
    )
    response = await client.get("/api/auth/me")

    assert response.status_code == 200
    assert response.json()["roles"] == ["manager"]


async def _login(client, email="jane@example.com", password="s3cret-pass") -> None:
    response = await client.post(
        "/api/auth/login", json={"email": email, "password": password}
    )
    assert response.status_code == 200


async def test_logout_revokes_previously_issued_tokens(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )
    await _login(client)
    stolen = dict(client.cookies)

    assert (await client.post("/api/auth/logout")).status_code == 204

    # A copy of the cookies captured before logout must be dead, not just the client's own.
    client.cookies.clear()
    for name, value in stolen.items():
        client.cookies.set(name, value)
    assert (await client.get("/api/auth/me")).status_code == 401
    assert (await client.post("/api/auth/refresh")).status_code == 401


async def test_logout_without_session_still_succeeds(client) -> None:
    response = await client.post("/api/auth/logout")

    assert response.status_code == 204


async def test_password_reset_revokes_existing_sessions(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-pass-123",
        role_name="administrator",
    )
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )
    await _login(client)
    victim_cookies = dict(client.cookies)

    client.cookies.clear()
    await _login(client, "admin@example.com", "admin-pass-123")
    reset = await client.post(
        f"/api/users/{target.id}/reset-password",
        json={"new_password": "brand-new-pass-1"},
    )
    assert reset.status_code == 204

    client.cookies.clear()
    for name, value in victim_cookies.items():
        client.cookies.set(name, value)
    assert (await client.get("/api/auth/me")).status_code == 401
    assert (await client.post("/api/auth/refresh")).status_code == 401
    # The admin's own session is unaffected, and the new password logs in normally.
    client.cookies.clear()
    await _login(client, "jane@example.com", "brand-new-pass-1")
    assert (await client.get("/api/auth/me")).status_code == 200


async def test_refresh_keeps_session_valid(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )
    await _login(client)

    assert (await client.post("/api/auth/refresh")).status_code == 200
    assert (await client.get("/api/auth/me")).status_code == 200


def _cookie_paths(response) -> dict[str, str]:
    """The Path attribute of each cookie a response sets or clears, by cookie name."""
    paths: dict[str, str] = {}
    for header in response.headers.get_list("set-cookie"):
        name = header.split("=", 1)[0]
        attributes = [part.strip() for part in header.split(";")[1:]]
        paths[name] = next(
            part.removeprefix("Path=")
            for part in attributes
            if part.startswith("Path=")
        )
    return paths


async def test_refresh_cookie_is_only_sent_to_the_auth_endpoints(
    client, db_session
) -> None:
    # The refresh token is the longest-lived credential and only the auth endpoints read it,
    # so the browser must not attach it to every other request. The access token is needed
    # by all of them and keeps the root path.
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    login = await client.post(
        "/api/auth/login",
        json={"email": "jane@example.com", "password": "s3cret-pass"},
    )
    refresh = await client.post("/api/auth/refresh")

    for response in (login, refresh):
        assert _cookie_paths(response) == {
            "access_token": "/",
            "refresh_token": "/api/auth",
        }


async def test_logout_clears_the_refresh_cookie_at_its_own_path(
    client, db_session
) -> None:
    # A cookie is only removed when the clearing header carries the path it was set with.
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )
    await _login(client)

    response = await client.post("/api/auth/logout")

    assert _cookie_paths(response) == {
        "access_token": "/",
        "refresh_token": "/api/auth",
    }


async def test_login_is_rate_limited(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )
    bad_login = {"email": "jane@example.com", "password": "wrong"}

    for _ in range(10):
        assert (await client.post("/api/auth/login", json=bad_login)).status_code == 401

    blocked = await client.post("/api/auth/login", json=bad_login)
    assert blocked.status_code == 429
    # The SPA only reads `detail`, so a different body shape would show users a bare
    # "Request failed with status 429".
    assert "login attempts" in blocked.json()["detail"]
    assert 1 <= int(blocked.headers["Retry-After"]) <= 60

    # The limit applies to the client, not to the outcome: a correct password is refused
    # too, otherwise a guesser could keep trying and only "win" once it finds the password.
    correct = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "s3cret-pass"}
    )
    assert correct.status_code == 429
    assert "access_token" not in correct.cookies


async def test_blocked_login_never_checks_the_password(
    client, db_session, monkeypatch
) -> None:
    checked = 0
    original = auth_api.authenticate_local_user

    async def counting(*args, **kwargs):
        nonlocal checked
        checked += 1
        return await original(*args, **kwargs)

    monkeypatch.setattr(auth_api, "authenticate_local_user", counting)
    bad_login = {"email": "nobody@example.com", "password": "wrong"}

    for _ in range(10):
        await client.post("/api/auth/login", json=bad_login)
    assert checked == 10

    assert (await client.post("/api/auth/login", json=bad_login)).status_code == 429
    assert checked == 10


async def test_login_is_allowed_again_after_the_window(
    client, db_session, monkeypatch
) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )
    bad_login = {"email": "jane@example.com", "password": "wrong"}
    for _ in range(11):
        await client.post("/api/auth/login", json=bad_login)
    assert (await client.post("/api/auth/login", json=bad_login)).status_code == 429

    real_time = time.time
    monkeypatch.setattr(time, "time", lambda: real_time() + 61)

    ok = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "s3cret-pass"}
    )
    assert ok.status_code == 200


async def test_failed_login_is_logged(client, db_session, caplog) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    with caplog.at_level(logging.WARNING, logger="app.api.auth"):
        await client.post(
            "/api/auth/login",
            json={"email": "jane@example.com", "password": "wrong-pass"},
        )
        await client.post(
            "/api/auth/login",
            json={"email": "nobody@example.com\nforged line", "password": "x"},
        )

    assert "Failed login attempt for 'jane@example.com'" in caplog.messages[0]
    # Never the submitted password, and control characters in the email stay escaped.
    assert "wrong-pass" not in caplog.text
    assert "\n" not in caplog.messages[1]


async def test_successful_login_is_not_logged_as_failure(
    client, db_session, caplog
) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    with caplog.at_level(logging.WARNING, logger="app.api.auth"):
        await client.post(
            "/api/auth/login",
            json={"email": "jane@example.com", "password": "s3cret-pass"},
        )

    assert caplog.messages == []


async def test_billing_alone_grants_no_project_or_company_endpoint(
    client, db_session
) -> None:
    await create_user(
        db_session,
        name_id="biller@example.com",
        password="s3cret-pass",
        role_name="billing",
    )
    login = await client.post(
        "/api/auth/login",
        json={"email": "biller@example.com", "password": "s3cret-pass"},
    )
    assert login.status_code == 200

    me = await client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["roles"] == ["billing"]

    for path in ("/api/projects", "/api/companies"):
        response = await client.get(path)
        assert response.status_code == 403, path
        assert response.json()["detail"] == "Insufficient permissions"


@pytest.mark.parametrize(
    ("stored", "typed"),
    [
        ("Bob@x.com", "bob@X.COM"),
        ("bob@x.com", "  bob@x.com "),
        ("josé@exämple.com", "JOSÉ@EXÄMPLE.com"),
    ],
)
async def test_login_ignores_case_spaces_and_accent_encoding(
    client, db_session, stored, typed
) -> None:
    await create_user(
        db_session, name_id=stored, password="s3cret-pass", role_name="consultant"
    )

    response = await client.post(
        "/api/auth/login", json={"email": typed, "password": "s3cret-pass"}
    )

    assert response.status_code == 200
    assert response.json()["name_id"] == stored


async def test_login_still_compares_the_password_exactly(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    response = await client.post(
        "/api/auth/login",
        json={"email": "jane@example.com", "password": "S3CRET-PASS"},
    )

    assert response.status_code == 401


async def test_login_with_something_that_is_not_an_address_fails_generically(
    client, db_session
) -> None:
    response = await client.post(
        "/api/auth/login", json={"email": "john.doe", "password": "whatever"}
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or password"


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("jane@example.com", "x" * (PASSWORD_MAX_LENGTH + 1)),
        ("x" * (LOGIN_EMAIL_MAX_LENGTH + 1), "pw"),
    ],
    ids=["password", "email"],
)
async def test_login_refuses_a_value_over_its_maximum_length(
    client, email: str, password: str
) -> None:
    response = await client.post(
        "/api/auth/login", json={"email": email, "password": password}
    )

    assert response.status_code == 422
    assert [error["type"] for error in response.json()["detail"]] == ["string_too_long"]
    assert not response.cookies


async def test_login_with_a_password_at_the_maximum_length(client, db_session) -> None:
    password = "x" * PASSWORD_MAX_LENGTH
    await create_user(
        db_session,
        name_id="jane@example.com",
        password=password,
        role_name="consultant",
    )

    response = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": password}
    )

    assert response.status_code == 200


async def test_login_with_a_padded_email_longer_than_a_stored_identity(
    client, db_session
) -> None:
    await create_user(
        db_session, name_id="jane@example.com", password="pw", role_name="consultant"
    )
    email = "jane@example.com".center(LOGIN_EMAIL_MAX_LENGTH)

    response = await client.post(
        "/api/auth/login", json={"email": email, "password": "pw"}
    )

    assert response.status_code == 200
