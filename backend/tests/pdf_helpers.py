"""A real one-page PDF for tests that stand in for the converter, so code that reads the
file afterwards (the void stamp) has something valid to read."""

import stat
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fpdf import FPDF

from app.pdf import runner


def fake_invoice_pdf(number: str) -> bytes:
    doc = FPDF(unit="pt", format="A4")
    doc.set_title(number)
    # Same number, same bytes: tests compare what was stored with what was rendered.
    doc.creation_date = datetime(2026, 1, 1, tzinfo=UTC)
    doc.add_page()
    doc.set_font("Helvetica", size=14)
    doc.text(60, 80, f"Invoice {number}")
    return bytes(doc.output())


# A stand-in for `soffice`: FAKE_MODE picks what it does with the file it is asked to convert.
FAKE = """#!/bin/sh
outdir=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "--outdir" ]; then outdir="$arg"; fi
  prev="$arg"
done
case "$FAKE_MODE" in
  ok) printf '%%PDF-1.7 fake' > "$outdir/invoice.pdf" ;;
  slow) sleep 1; printf '%%PDF-1.7 fake' > "$outdir/invoice.pdf" ;;
  fail) echo "boom" >&2; exit 1 ;;
  nofile) exit 0 ;;
  sleep) sleep 30 ;;
  version) echo "LibreOffice fake" ;;
esac
"""


def install_fake_soffice(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Makes the converter run the fake above, with its profiles and scratch directories under
    `tmp_path`. Returns a function that sets the fake's mode, carrying those two directories."""
    script = tmp_path / "soffice"
    script.write_text(FAKE)
    script.chmod(script.stat().st_mode | stat.S_IXUSR)
    scratch = tmp_path / "tmp"
    scratch.mkdir()
    monkeypatch.setattr(runner, "soffice_path", lambda: str(script))
    monkeypatch.setattr(runner, "PROFILE_ROOT", tmp_path / "lo")
    monkeypatch.setattr("tempfile.tempdir", str(scratch))

    def mode(name: str) -> None:
        monkeypatch.setenv("FAKE_MODE", name)

    mode.scratch = scratch  # type: ignore[attr-defined]
    mode.profiles = tmp_path / "lo"  # type: ignore[attr-defined]
    return mode
