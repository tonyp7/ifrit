# syntax=docker/dockerfile:1
#
# Single multi-stage build producing one combined image (nginx + static frontend +
# FastAPI/uvicorn). There is no separate "web" image; this is intentionally the
# only Dockerfile for the app.
#
# Build from the REPO ROOT so both backend/ and frontend/ are in context:
#   docker build -f docker/Dockerfile -t ifrit .
# (docker/build.sh wraps this.)
#
# Unresolved / deliberately deferred (see the PR or ping before changing either):
# - scripts/seed_admin.py is NOT run automatically by docker/entrypoint.sh. Every
#   other deployment gets a genuinely admin-less database until someone runs it
#   by hand (`docker compose exec app python -m scripts.seed_admin`) — see
#   .env.example. Auto-seeding a known bootstrap account on every fresh
#   deployment felt like the wrong default to pick silently.
# - Nothing that handles untrusted input runs as root: docker/entrypoint.sh starts as root only
#   to repair the ownership of the storage volume, then drops to the `ifrit` user for good and
#   runs migrations, uvicorn, nginx and LibreOffice as it. nginx listens on 8080 so that it
#   needs neither root nor a capability to bind its port.

# ---------------------------------------------------------------------------
# Stage 1: frontend build — Vite SPA -> static dist/
# ---------------------------------------------------------------------------
FROM node:26-slim AS frontend-build
WORKDIR /src

# Pin the exact pnpm version for reproducible builds, and keep it identical to the pnpm
# version in .github/workflows/ci.yml (the lockfile records no pnpm version, only its own
# format). Installed with npm because Node 25 and later no longer bundle corepack.
RUN npm install -g pnpm@12.6.0

# Dependencies first, in their own layer, so an app-code-only change doesn't bust
# the (slow) install cache.
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY frontend/ ./
RUN pnpm build

# ---------------------------------------------------------------------------
# Stage 2: backend build — installs the FastAPI app via uv, on Debian Trixie Slim
# (a deliberate choice other parts of this Dockerfile depend on, e.g. Stage 3's
# Debian-specific apt-get flow — don't switch base OS/arch without checking those)
#
# Stage 3 must use the same Python minor as this stage: the venv built here is copied
# there and its interpreter links point at this stage's Python. Keep the two FROM lines
# identical, and in step with `requires-python` in backend/pyproject.toml and the Python
# set for the backend job in .github/workflows/ci.yml.
# ---------------------------------------------------------------------------
FROM python:3.14-slim-trixie AS backend-build
WORKDIR /app

# Official, pinned uv distribution image — see https://docs.astral.sh/uv/guides/integration/docker/
COPY --from=ghcr.io/astral-sh/uv:0.13.6 /uv /uvx /usr/local/bin/

# Dependencies first, in their own layer (same rationale as the frontend stage
# above) — `--no-install-project` skips installing the app package itself until
# the actual source is present.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-install-project --no-dev

COPY backend/ ./
RUN uv sync --frozen --no-dev

# ---------------------------------------------------------------------------
# Stage 3: final — nginx (serves the static SPA, reverse-proxies /api/* to
# uvicorn) + the backend venv, both running in this one container. Supervised by
# a plain entrypoint script (docker/entrypoint.sh) rather than a separate process
# manager package.
# ---------------------------------------------------------------------------
FROM python:3.14-slim-trixie AS final

# DEBIAN_FRONTEND=noninteractive is scoped to this RUN only (not ENV), so it
# never leaks into the final image's runtime environment. Without it, apt-get
# still installs nginx fine, but debconf wastes time/noise cascading through
# Dialog -> Readline -> Teletype frontends (none usable in a build layer with
# no TTY) before landing on Noninteractive anyway.
# fonts-liberation: the Reporting screen's PDF export (fpdf2) renders in
# Liberation Sans — this slim base image has no fonts installed at all otherwise.
# fonts-noto-cjk: Chinese, Japanese and Korean glyphs, which Liberation lacks. LibreOffice falls
# back to it on its own for the invoice PDF; the report export (fpdf2) loads its Sans files as a
# per-glyph fallback behind Liberation Sans.
# libmagic1: the shared library behind python-magic, which sniffs an upload's real
# content type from its bytes.
# libreoffice-writer (+ libreoffice-java-common): the headless converter that turns the filled
# invoice template (an ODT file) into the invoice PDF. Installed without recommends, so no
# language packs, help or GUI extras.
RUN DEBIAN_FRONTEND=noninteractive apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends nginx fonts-liberation fonts-noto-cjk libmagic1 libreoffice-writer libreoffice-java-common \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# The fully-synced venv + application source from stage 2.
COPY --from=backend-build /app /app
ENV PATH="/app/.venv/bin:${PATH}"

# The built SPA from stage 1.
COPY --from=frontend-build /src/dist /usr/share/nginx/html

COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# The unprivileged user everything runs as once the entrypoint has dropped root. Fixed ids, so a
# bind-mounted storage folder can be chowned from the host without starting the container.
# /app/storage is created owned by it: a new named volume copies that owner, so only volumes
# written by an earlier, root-run version need the entrypoint's ownership repair. HOME is a
# writable folder, because LibreOffice refuses to start without one. It is world-readable (and
# holds nothing): `docker compose exec` runs as root without CAP_DAC_OVERRIDE, and a root that
# cannot traverse HOME fails inside asyncpg while it looks for SSL files there.
RUN groupadd --system --gid 10001 ifrit \
    && useradd --system --uid 10001 --gid ifrit --home-dir /home/ifrit --create-home --shell /usr/sbin/nologin ifrit \
    && chmod 755 /home/ifrit \
    && mkdir -p /app/storage \
    && chown ifrit:ifrit /app/storage
ENV HOME=/home/ifrit

EXPOSE 8080

# /api/health is unauthenticated and already implemented (backend/app/main.py).
# No curl/wget in this image; a stdlib check avoids adding either just for this.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python3 -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8080/api/health', timeout=3)" || exit 1

ENTRYPOINT ["/entrypoint.sh"]
