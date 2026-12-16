import uuid
from contextlib import nullcontext

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models.user import User
from app.schemas.user import PASSWORD_MAX_LENGTH
from scripts import seed_admin as seed_admin_script
from tests.factories import create_user, ensure_role


async def _login(client, name_id: str, password: str) -> None:
    response = await client.post(
        "/api/auth/login", json={"email": name_id, "password": password}
    )
    assert response.status_code == 200


async def test_admin_can_reset_local_user_password(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-pass",
        role_name="administrator",
    )
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password="old-pass",
        role_name="consultant",
    )

    await _login(client, "admin@example.com", "admin-pass")
    response = await client.post(
        f"/api/users/{target.id}/reset-password",
        json={"new_password": "new-secret-pass"},
    )
    assert response.status_code == 204

    # Old password no longer works, new one does.
    old = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "old-pass"}
    )
    assert old.status_code == 401

    new = await client.post(
        "/api/auth/login",
        json={"email": "jane@example.com", "password": "new-secret-pass"},
    )
    assert new.status_code == 200


async def test_non_admin_cannot_reset_password(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="project_admin@example.com",
        password="project_admin-pass",
        role_name="manager",
    )
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password="old-pass",
        role_name="consultant",
    )

    await _login(client, "project_admin@example.com", "project_admin-pass")
    response = await client.post(
        f"/api/users/{target.id}/reset-password",
        json={"new_password": "new-secret-pass"},
    )
    assert response.status_code == 403


async def test_reset_password_requires_auth(client, db_session) -> None:
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password="old-pass",
        role_name="consultant",
    )

    response = await client.post(
        f"/api/users/{target.id}/reset-password",
        json={"new_password": "new-secret-pass"},
    )
    assert response.status_code == 401


async def test_cannot_reset_password_for_sso_user(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-pass",
        role_name="administrator",
    )
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password=None,
        role_name="consultant",
        is_sso=True,
    )

    await _login(client, "admin@example.com", "admin-pass")
    response = await client.post(
        f"/api/users/{target.id}/reset-password",
        json={"new_password": "new-secret-pass"},
    )
    assert response.status_code == 400


async def test_new_user_defaults_to_system_theme(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    await _login(client, "jane@example.com", "s3cret-pass")
    response = await client.get("/api/auth/me")

    assert response.status_code == 200
    assert response.json()["theme_preference"] == "system"


async def test_user_can_update_own_theme_preference(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    await _login(client, "jane@example.com", "s3cret-pass")
    response = await client.patch(
        "/api/users/me/theme-preference", json={"theme_preference": "dark"}
    )

    assert response.status_code == 200
    assert response.json()["theme_preference"] == "dark"

    # Persisted, not just returned in the response.
    me = await client.get("/api/auth/me")
    assert me.json()["theme_preference"] == "dark"


async def test_update_theme_preference_requires_auth(client, db_session) -> None:
    response = await client.patch(
        "/api/users/me/theme-preference", json={"theme_preference": "dark"}
    )
    assert response.status_code == 401


async def test_list_users_filters_by_search(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-pass",
        role_name="administrator",
        full_name="Admin User",
    )
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="pw",
        role_name="consultant",
        full_name="Jane Doe",
    )
    await create_user(
        db_session,
        name_id="john@example.com",
        password="pw",
        role_name="consultant",
        full_name="John Smith",
    )

    await _login(client, "admin@example.com", "admin-pass")
    response = await client.get("/api/users", params={"search": "jane"})

    assert response.status_code == 200
    names = [u["full_name"] for u in response.json()["items"]]
    assert names == ["Jane Doe"]


async def test_list_users_search_is_case_insensitive_substring(
    client, db_session
) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-pass",
        role_name="administrator",
        full_name="Admin User",
    )
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="pw",
        role_name="consultant",
        full_name="Jane Doe",
    )

    await _login(client, "admin@example.com", "admin-pass")
    response = await client.get("/api/users", params={"search": "DOE"})

    assert response.status_code == 200
    assert [u["full_name"] for u in response.json()["items"]] == ["Jane Doe"]


async def test_update_theme_preference_rejects_invalid_value(
    client, db_session
) -> None:
    await create_user(
        db_session,
        name_id="jane@example.com",
        password="s3cret-pass",
        role_name="consultant",
    )

    await _login(client, "jane@example.com", "s3cret-pass")
    response = await client.patch(
        "/api/users/me/theme-preference", json={"theme_preference": "solarized"}
    )
    assert response.status_code == 422


async def _login_admin(client, db_session, name_id: str = "admin@example.com") -> None:
    await create_user(
        db_session,
        name_id=name_id,
        password="admin-password-12",
        role_name="administrator",
        full_name="Admin User",
    )
    await _login(client, name_id, "admin-password-12")


async def test_create_local_user(client, db_session) -> None:
    await _login_admin(client, db_session)
    await ensure_role(db_session, "consultant")

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "a-strong-password-123",
        },
    )
    assert response.status_code == 201
    body = response.json()
    assert body["full_name"] == "New Consultant"
    assert body["roles"] == ["consultant"]
    assert body["is_sso"] is False
    assert body["is_active"] is True

    # The password actually works.
    new_login = await client.post(
        "/api/auth/login",
        json={
            "email": "new-consultant@example.com",
            "password": "a-strong-password-123",
        },
    )
    assert new_login.status_code == 200


async def test_create_local_user_requires_password(client, db_session) -> None:
    await _login_admin(client, db_session)

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": ["consultant"],
        },
    )
    assert response.status_code == 422


async def test_create_local_user_rejects_short_password(client, db_session) -> None:
    await _login_admin(client, db_session)

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "short1",
        },
    )
    assert response.status_code == 422


async def test_create_local_user_rejects_non_printable_password(
    client, db_session
) -> None:
    await _login_admin(client, db_session)

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "has-a-tab\tcharacter-in-it",
        },
    )
    assert response.status_code == 422


async def test_create_local_user_allows_spaces_and_unicode_password(
    client, db_session
) -> None:
    await _login_admin(client, db_session)
    await ensure_role(db_session, "consultant")

    password = "correct 马 horse 🐴 battery staple"
    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": password,
        },
    )
    assert response.status_code == 201

    login = await client.post(
        "/api/auth/login",
        json={"email": "new-consultant@example.com", "password": password},
    )
    assert login.status_code == 200


async def test_create_sso_user_rejects_password(client, db_session) -> None:
    await _login_admin(client, db_session)

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": True,
            "roles": ["consultant"],
            "password": "a-strong-password-123",
        },
    )
    assert response.status_code == 422


async def test_create_sso_user_without_password(client, db_session) -> None:
    await _login_admin(client, db_session)
    await ensure_role(db_session, "consultant")

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New SSO Consultant",
            "name_id": "sso-consultant@example.com",
            "is_sso": True,
            "roles": ["consultant"],
        },
    )
    assert response.status_code == 201
    assert response.json()["is_sso"] is True


async def test_create_billing_only_user(client, db_session) -> None:
    await _login_admin(client, db_session)
    await ensure_role(db_session, "billing")

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Biller",
            "name_id": "new-biller@example.com",
            "is_sso": False,
            "roles": ["billing"],
            "password": "a-strong-password-123",
        },
    )
    assert response.status_code == 201
    assert response.json()["roles"] == ["billing"]


async def test_create_user_rejects_unknown_role(client, db_session) -> None:
    await _login_admin(client, db_session)

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": ["accountant"],
            "password": "a-strong-password-123",
        },
    )
    assert response.status_code == 422


async def test_create_user_requires_at_least_one_role(client, db_session) -> None:
    await _login_admin(client, db_session)

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": [],
            "password": "a-strong-password-123",
        },
    )
    assert response.status_code == 422


async def test_create_user_rejects_duplicate_name_id(client, db_session) -> None:
    await _login_admin(client, db_session)
    await create_user(
        db_session, name_id="jane@example.com", password="pw", role_name="consultant"
    )

    response = await client.post(
        "/api/users",
        json={
            "full_name": "Another Jane",
            "name_id": "jane@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "a-strong-password-123",
        },
    )
    assert response.status_code == 409


async def test_create_user_requires_administrator(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="project_admin@example.com",
        password="project_admin-pass",
        role_name="manager",
    )
    await _login(client, "project_admin@example.com", "project_admin-pass")

    response = await client.post(
        "/api/users",
        json={
            "full_name": "New Consultant",
            "name_id": "new-consultant@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "a-strong-password-123",
        },
    )
    assert response.status_code == 403


async def test_admin_cannot_remove_own_administrator_role(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-password-12",
        role_name="administrator",
        full_name="Admin User",
    )
    await _login(client, "admin@example.com", "admin-password-12")

    me = await client.get("/api/auth/me")
    admin_id = me.json()["id"]

    response = await client.patch(
        f"/api/users/{admin_id}",
        json={
            "full_name": "Admin User",
            "name_id": "admin@example.com",
            "is_sso": False,
            "roles": ["manager"],
        },
    )
    assert response.status_code == 400


async def test_admin_can_edit_own_non_role_fields(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-password-12",
        role_name="administrator",
        full_name="Admin User",
    )
    await _login(client, "admin@example.com", "admin-password-12")

    me = await client.get("/api/auth/me")
    admin_id = me.json()["id"]

    response = await client.patch(
        f"/api/users/{admin_id}",
        json={
            "full_name": "Renamed Admin",
            "name_id": "admin@example.com",
            "is_sso": False,
            "roles": ["administrator"],
        },
    )
    assert response.status_code == 200
    assert response.json()["full_name"] == "Renamed Admin"


async def test_admin_cannot_deactivate_own_account(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="admin@example.com",
        password="admin-password-12",
        role_name="administrator",
        full_name="Admin User",
    )
    await _login(client, "admin@example.com", "admin-password-12")

    me = await client.get("/api/auth/me")
    admin_id = me.json()["id"]

    response = await client.post(f"/api/users/{admin_id}/deactivate")
    assert response.status_code == 400


async def test_admin_can_deactivate_another_user(client, db_session) -> None:
    await _login_admin(client, db_session)
    target = await create_user(
        db_session, name_id="jane@example.com", password="pw", role_name="consultant"
    )

    response = await client.post(f"/api/users/{target.id}/deactivate")
    assert response.status_code == 204

    # A deactivated user disappears from the list entirely.
    listing = await client.get("/api/users")
    assert target.id not in {uuid.UUID(u["id"]) for u in listing.json()["items"]}


async def test_deactivated_user_is_not_found_on_every_route(client, db_session) -> None:
    await _login_admin(client, db_session)
    target = await create_user(
        db_session, name_id="jane@example.com", password="pw", role_name="consultant"
    )
    assert (await client.post(f"/api/users/{target.id}/deactivate")).status_code == 204

    base = f"/api/users/{target.id}"
    payload = {
        "full_name": "Jane",
        "name_id": "jane@example.com",
        "is_sso": False,
        "roles": ["consultant"],
    }
    responses = [
        await client.get(base),
        await client.patch(base, json=payload),
        await client.post(f"{base}/deactivate"),
        await client.post(
            f"{base}/reset-password", json={"new_password": "a-new-password-1"}
        ),
    ]
    assert [r.status_code for r in responses] == [404] * len(responses)


async def test_deactivated_user_cannot_log_in(client, db_session) -> None:
    await _login_admin(client, db_session)
    target = await create_user(
        db_session, name_id="jane@example.com", password="pw", role_name="consultant"
    )
    await client.post(f"/api/users/{target.id}/deactivate")

    login = await client.post(
        "/api/auth/login", json={"email": "jane@example.com", "password": "pw"}
    )
    assert login.status_code == 401


async def test_name_id_can_be_reused_after_deactivation(client, db_session) -> None:
    await _login_admin(client, db_session)
    old = await create_user(
        db_session,
        name_id="jane@example.com",
        password="old-password",
        role_name="consultant",
    )
    await client.post(f"/api/users/{old.id}/deactivate")

    created = await client.post(
        "/api/users",
        json={
            "full_name": "Jane Again",
            "name_id": "jane@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "a-brand-new-password",
        },
    )
    assert created.status_code == 201
    assert created.json()["id"] != str(old.id)

    # Only the new identity can log in.
    await client.post("/api/auth/logout")
    assert (
        await client.post(
            "/api/auth/login",
            json={"email": "jane@example.com", "password": "old-password"},
        )
    ).status_code == 401
    assert (
        await client.post(
            "/api/auth/login",
            json={"email": "jane@example.com", "password": "a-brand-new-password"},
        )
    ).status_code == 200


async def test_name_id_still_unique_among_active_users(client, db_session) -> None:
    await _login_admin(client, db_session)
    await create_user(
        db_session, name_id="jane@example.com", password="pw", role_name="consultant"
    )
    duplicate = await client.post(
        "/api/users",
        json={
            "full_name": "Jane Two",
            "name_id": "jane@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "a-brand-new-password",
        },
    )
    assert duplicate.status_code == 409


async def test_switching_local_user_to_sso_clears_password(client, db_session) -> None:
    await _login_admin(client, db_session)
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password="old-password-123",
        role_name="consultant",
    )

    response = await client.patch(
        f"/api/users/{target.id}",
        json={
            "full_name": "Jane Doe",
            "name_id": "jane@example.com",
            "is_sso": True,
            "roles": ["consultant"],
        },
    )
    assert response.status_code == 200
    assert response.json()["is_sso"] is True

    # Old local password no longer works.
    login = await client.post(
        "/api/auth/login",
        json={"email": "jane@example.com", "password": "old-password-123"},
    )
    assert login.status_code == 401

    # Reset-password now correctly rejects it as an SSO account.
    reset = await client.post(
        f"/api/users/{target.id}/reset-password",
        json={"new_password": "another-password-1"},
    )
    assert reset.status_code == 400


async def test_switching_sso_user_to_local_requires_password(
    client, db_session
) -> None:
    await _login_admin(client, db_session)
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password=None,
        role_name="consultant",
        is_sso=True,
    )

    response = await client.patch(
        f"/api/users/{target.id}",
        json={
            "full_name": "Jane Doe",
            "name_id": "jane@example.com",
            "is_sso": False,
            "roles": ["consultant"],
        },
    )
    assert response.status_code == 422


async def test_switching_sso_user_to_local_with_password(client, db_session) -> None:
    await _login_admin(client, db_session)
    target = await create_user(
        db_session,
        name_id="jane@example.com",
        password=None,
        role_name="consultant",
        is_sso=True,
    )

    response = await client.patch(
        f"/api/users/{target.id}",
        json={
            "full_name": "Jane Doe",
            "name_id": "jane@example.com",
            "is_sso": False,
            "roles": ["consultant"],
            "password": "brand-new-password-1",
        },
    )
    assert response.status_code == 200
    assert response.json()["is_sso"] is False

    login = await client.post(
        "/api/auth/login",
        json={"email": "jane@example.com", "password": "brand-new-password-1"},
    )
    assert login.status_code == 200


async def test_list_users_paginated_response_shape(client, db_session) -> None:
    await _login_admin(client, db_session)

    response = await client.get("/api/users")
    assert response.status_code == 200
    body = response.json()
    assert set(body.keys()) == {"items", "total", "page", "page_size"}
    assert body["page"] == 1
    assert body["page_size"] == 50


async def test_list_users_sort_composes_with_pagination(client, db_session) -> None:
    # Sorting must happen server-side, before pagination splits rows into pages:
    # a client-side-only sort only reorders whatever page is already in memory,
    # which silently breaks once there's more than one page.
    await _login_admin(client, db_session)
    for i in range(54):
        await create_user(
            db_session,
            name_id=f"user{i:03d}@example.com",
            password="pw",
            role_name="consultant",
            full_name=f"User {i:03d}",
        )

    page1 = await client.get(
        "/api/users", params={"page": 1, "sort_by": "full_name", "sort_dir": "desc"}
    )
    page2 = await client.get(
        "/api/users", params={"page": 2, "sort_by": "full_name", "sort_dir": "desc"}
    )
    assert page1.status_code == 200
    page1_names = [item["full_name"] for item in page1.json()["items"]]
    page2_names = [item["full_name"] for item in page2.json()["items"]]

    # 54 consultants + the seeded admin = 55 rows total.
    assert page1.json()["total"] == 55
    assert page1_names[0] == "User 053"
    assert page1_names == sorted(page1_names, reverse=True)
    assert page2_names == sorted(page2_names, reverse=True)


async def test_list_users_unknown_sort_by_falls_back_to_default(
    client, db_session
) -> None:
    await _login_admin(client, db_session)
    await create_user(
        db_session,
        name_id="zoe@example.com",
        password="pw",
        role_name="consultant",
        full_name="Zoe",
    )
    await create_user(
        db_session,
        name_id="amy@example.com",
        password="pw",
        role_name="consultant",
        full_name="Amy",
    )

    response = await client.get("/api/users", params={"sort_by": "not_a_real_column"})
    assert response.status_code == 200
    names = [item["full_name"] for item in response.json()["items"]]
    # Default order is full_name ascending: the seeded admin ("Jane Doe" via the
    # create_user factory default, or whatever _login_admin's own account is named)
    # sorts wherever it falls alphabetically; just check Amy comes before Zoe.
    assert names.index("Amy") < names.index("Zoe")


def _user_payload(name_id: str, *, is_sso: bool = False) -> dict[str, object]:
    payload: dict[str, object] = {
        "full_name": "Identity Test",
        "name_id": name_id,
        "is_sso": is_sso,
        "roles": ["consultant"],
    }
    if not is_sso:
        payload["password"] = "a-strong-password-123"
    return payload


async def _admin_with_consultant_role(client, db_session) -> None:
    await _login_admin(client, db_session)
    await ensure_role(db_session, "consultant")


@pytest.mark.parametrize(
    "name_id",
    ["john.doe", "@b.co", "a b@c.com", "John <a@b.co>", "a@b..co", "x" * 251 + "@b.co"],
)
async def test_local_user_identity_must_be_an_email(
    client, db_session, name_id
) -> None:
    await _admin_with_consultant_role(client, db_session)

    response = await client.post("/api/users", json=_user_payload(name_id))

    assert response.status_code == 422


async def test_over_long_sso_identity_is_rejected(client, db_session) -> None:
    await _admin_with_consultant_role(client, db_session)

    response = await client.post(
        "/api/users", json=_user_payload("x" * (PASSWORD_MAX_LENGTH + 1), is_sso=True)
    )

    assert response.status_code == 422


@pytest.mark.parametrize(
    ("name_id", "is_sso", "stored"),
    [
        ("admin@localhost", False, "admin@localhost"),
        ("josé@exämple.com", False, "josé@exämple.com"),
        ("  Bob@X.com ", False, "Bob@X.com"),
        ("  CORP\\jdoe ", True, "CORP\\jdoe"),
    ],
)
async def test_identity_is_stored_trimmed_with_its_case(
    client, db_session, name_id, is_sso, stored
) -> None:
    await _admin_with_consultant_role(client, db_session)

    response = await client.post(
        "/api/users", json=_user_payload(name_id, is_sso=is_sso)
    )

    assert response.status_code == 201
    assert response.json()["name_id"] == stored


@pytest.mark.parametrize(
    ("existing", "duplicate"),
    [
        ("bob@x.com", "Bob@X.com"),
        ("josé@x.com", "josé@x.com"),
        ("JOSÉ@x.com", "josé@x.com"),
    ],
)
async def test_identity_differing_only_in_case_or_encoding_is_a_duplicate(
    client, db_session, existing, duplicate
) -> None:
    await _admin_with_consultant_role(client, db_session)
    first = await client.post("/api/users", json=_user_payload(existing))
    assert first.status_code == 201

    response = await client.post("/api/users", json=_user_payload(duplicate))

    assert response.status_code == 409


async def test_renaming_to_another_users_identity_in_another_case_conflicts(
    client, db_session
) -> None:
    await _admin_with_consultant_role(client, db_session)
    await client.post("/api/users", json=_user_payload("bob@x.com"))
    other = await client.post("/api/users", json=_user_payload("carol@x.com"))

    response = await client.patch(
        f"/api/users/{other.json()['id']}",
        json={
            "full_name": "Carol",
            "name_id": "BOB@x.com",
            "is_sso": False,
            "roles": ["consultant"],
        },
    )

    assert response.status_code == 409


async def test_changing_only_the_case_of_an_identity_is_saved(
    client, db_session
) -> None:
    await _admin_with_consultant_role(client, db_session)
    created = await client.post("/api/users", json=_user_payload("bob@x.com"))

    response = await client.patch(
        f"/api/users/{created.json()['id']}",
        json={
            "full_name": "Bob",
            "name_id": "Bob@X.com",
            "is_sso": False,
            "roles": ["consultant"],
        },
    )

    assert response.status_code == 200
    assert response.json()["name_id"] == "Bob@X.com"


async def test_deactivated_identity_can_be_reused_in_another_case(
    client, db_session
) -> None:
    await _admin_with_consultant_role(client, db_session)
    created = await client.post("/api/users", json=_user_payload("bob@x.com"))
    deactivated = await client.post(f"/api/users/{created.json()['id']}/deactivate")
    assert deactivated.status_code == 204

    response = await client.post("/api/users", json=_user_payload("Bob@x.com"))

    assert response.status_code == 201
    assert response.json()["id"] != created.json()["id"]


async def test_switching_sso_to_local_requires_an_email_identity(
    client, db_session
) -> None:
    await _admin_with_consultant_role(client, db_session)
    created = await client.post("/api/users", json=_user_payload("jdoe", is_sso=True))

    response = await client.patch(
        f"/api/users/{created.json()['id']}",
        json=_user_payload("jdoe"),
    )

    assert response.status_code == 422


async def test_seed_admin_finds_the_account_whatever_its_case(
    db_session, monkeypatch
) -> None:
    for role in ("administrator", "manager", "billing"):
        await ensure_role(db_session, role)
    monkeypatch.setattr(
        seed_admin_script, "async_session_factory", lambda: nullcontext(db_session)
    )
    monkeypatch.setattr(settings, "seed_admin_email", " Admin@Example.com ")
    monkeypatch.setattr(settings, "seed_admin_password", "a-strong-password-123")
    await seed_admin_script.seed_admin()
    monkeypatch.setattr(settings, "seed_admin_email", "admin@example.COM")

    await seed_admin_script.seed_admin()

    names = (await db_session.execute(select(User.name_id))).scalars().all()
    assert names == ["Admin@Example.com"]


async def test_seed_admin_refuses_a_password_too_long_to_sign_in_with(
    db_session, monkeypatch
) -> None:
    for role in ("administrator", "manager", "billing"):
        await ensure_role(db_session, role)
    monkeypatch.setattr(
        seed_admin_script, "async_session_factory", lambda: nullcontext(db_session)
    )
    monkeypatch.setattr(settings, "seed_admin_email", "admin@example.com")
    monkeypatch.setattr(
        settings, "seed_admin_password", "x" * (PASSWORD_MAX_LENGTH + 1)
    )

    with pytest.raises(
        RuntimeError, match=f"SEED_ADMIN_PASSWORD must be at most {PASSWORD_MAX_LENGTH}"
    ):
        await seed_admin_script.seed_admin()

    assert (await db_session.execute(select(User.id))).all() == []


async def test_seed_admin_rerun_ignores_the_password_length(
    db_session, monkeypatch
) -> None:
    for role in ("administrator", "manager", "billing"):
        await ensure_role(db_session, role)
    monkeypatch.setattr(
        seed_admin_script, "async_session_factory", lambda: nullcontext(db_session)
    )
    monkeypatch.setattr(settings, "seed_admin_email", "admin@example.com")
    monkeypatch.setattr(settings, "seed_admin_password", "a-strong-password-123")
    await seed_admin_script.seed_admin()
    monkeypatch.setattr(
        settings, "seed_admin_password", "x" * (PASSWORD_MAX_LENGTH + 1)
    )

    await seed_admin_script.seed_admin()

    assert len((await db_session.execute(select(User.id))).all()) == 1
