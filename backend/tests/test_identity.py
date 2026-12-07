import pytest

from app.core.identity import is_valid_email, normalize_identity


@pytest.mark.parametrize(
    "email",
    [
        "a@b.co",
        "admin@localhost",
        "josé@exämple.com",
        "用户@例子.公司",
        "a.b+tag@x.co",
        "o'neil@x.co",
    ],
)
def test_accepts_addresses(email: str) -> None:
    assert is_valid_email(email)


@pytest.mark.parametrize(
    "email",
    [
        "",
        "notanemail",
        "john.doe",
        "@b.co",
        "a@",
        "a b@c.com",
        "John <a@b.co>",
        "a@b.co junk",
        "a@@b.co",
        "a@b.co, c@d.co",
        "a@.co",
        "a@b.",
        "a@b..co",
        "a\x00@b.co",
        "a b@c.co",
    ],
)
def test_rejects_everything_else(email: str) -> None:
    assert not is_valid_email(email)


def test_normalizing_trims_composes_accents_and_keeps_case() -> None:
    assert normalize_identity(" José@X.com\n") == "José@X.com"
