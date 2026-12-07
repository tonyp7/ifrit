"""Login identities: how they are cleaned, and what makes a local one an email address."""

import unicodedata
from email.utils import parseaddr

MAX_IDENTITY_LENGTH = 255


def normalize_identity(value: str) -> str:
    """The form an identity is stored and compared in. Letter case is kept: comparisons
    ignore it, but the address is shown as it was typed."""
    # NFC, because an accented letter typed as one character and as a letter followed by
    # a combining accent looks identical and would otherwise be two different accounts.
    return unicodedata.normalize("NFC", value.strip())


def is_valid_email(email: str) -> bool:
    """A deliberately loose shape check: one bare address. Non-ASCII characters and a
    domain without a dot (admin@localhost) are both legitimate."""
    # parseaddr is a parser, not a validator: it rewrites some inputs ("a@b.co junk"
    # becomes "a@b.cojunk") and passes others through untouched ("john.doe"), hence
    # the comparison with the input and the explicit checks.
    _, address = parseaddr(email)
    local, _, domain = address.rpartition("@")
    return (
        address == email
        and bool(local)
        and all(domain.split("."))
        and email.isprintable()
        and " " not in email
    )
