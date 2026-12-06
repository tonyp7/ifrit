#!/bin/bash
# Container entrypoint. Two phases in one script:
#
#   1. As root (the container's default user): repair the ownership of the storage folder, then
#      replace this process with the same script running as the unprivileged `ifrit` user.
#      Nothing that parses untrusted input (uploads, templates, images) ever runs as root.
#   2. As `ifrit`: migrate, then run uvicorn and nginx until either one exits or the container
#      is told to stop.
#
# bash (not /bin/sh) specifically for `wait -n` below — Debian's default dash doesn't support
# it, but bash ships in python:3.14-slim-trixie by default.
set -euo pipefail

APP_USER=ifrit
STORAGE="${STORAGE_ROOT:-/app/storage}"

if [ "$(id -u)" = "0" ]; then
    mkdir -p "$STORAGE"
    # Volumes written by an earlier version of this image belong to root, which the unprivileged
    # user cannot read. Walk the folder only when its top-level owner is wrong, so a big storage
    # volume is not scanned on every restart. A failure (an NFS export that squashes root, say)
    # is not fatal here: the check below reports it with the fix.
    if [ "$(stat -c %U "$STORAGE")" != "$APP_USER" ]; then
        echo "entrypoint: giving $APP_USER ownership of $STORAGE (one time)" >&2
        chown -R "$APP_USER:$APP_USER" "$STORAGE" \
            || echo "entrypoint: could not change the owner of $STORAGE" >&2
    fi
    # The log pipes are owned by root, and nginx reopens /dev/stdout by path for its access log,
    # which the unprivileged user could not do. A container started with `user:` gets this from
    # the runtime; here the owner changes only after the drop, so it is done by hand.
    chown "$APP_USER" /proc/self/fd/1 /proc/self/fd/2 2>/dev/null || true
    # exec keeps this PID, so signals from `docker stop` still reach the script below.
    # --no-new-privs: nothing started from here on can gain privileges through a setuid file.
    exec setpriv --reuid="$APP_USER" --regid="$APP_USER" --init-groups --no-new-privs \
        /entrypoint.sh "$@"
fi

# Reached as `ifrit`, or directly when the operator starts the container with `user:`/`--user`
# (in which case nothing above could repair the folder). Fail now, with the fix, instead of at the
# first upload or invoice.
probe="$STORAGE/.write-test-$$"
if ! { touch "$probe" && rm -f "$probe"; } 2>/dev/null || [ ! -r "$STORAGE" ]; then
    cat >&2 <<MSG
entrypoint: $STORAGE is not readable and writable by uid $(id -u).
Give that user the folder. For a folder on the host (a bind mount):
  sudo chown -R $(id -u):$(id -g) <the folder>
and for a Docker volume:
  docker run --rm -v <volume>:/data busybox chown -R $(id -u):$(id -g) /data
or run the container as root (the default) and it repairs the owner by itself.
MSG
    exit 1
fi

# Idempotent (alembic does nothing when the database is already at head), so it is safe to run
# on every start rather than needing a separate migration step.
alembic upgrade head

# Bound to localhost only: nginx is the sole caller, from inside this same
# container (see docker/nginx.conf's /api/ location) — never exposed directly.
uvicorn app.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 20 &
UVICORN_PID=$!

nginx -g 'daemon off;' &
NGINX_PID=$!

stopping=0

# uvicorn finishes the requests in flight on TERM; nginx does the same on QUIT (its TERM drops
# them), so each gets the signal that means "drain, then exit".
stop_children() {
    kill -TERM "$UVICORN_PID" 2>/dev/null || true
    kill -QUIT "$NGINX_PID" 2>/dev/null || true
}

on_stop() {
    stopping=1
    stop_children
}
trap on_stop TERM INT

# Returns as soon as either process exits (or a signal arrives), then tears the other down, so
# a crashed child stops the whole container instead of leaving a half-alive one behind.
exit_code=0
wait -n "$UVICORN_PID" "$NGINX_PID" || exit_code=$?
stop_children

# Wait for both to be really gone. Looped, because a signal makes `wait` return early.
while kill -0 "$UVICORN_PID" 2>/dev/null || kill -0 "$NGINX_PID" 2>/dev/null; do
    wait "$UVICORN_PID" "$NGINX_PID" 2>/dev/null || true
done

# A stop that was asked for is a clean exit, not the 143 that `docker stop` would report as a failure.
if [ "$stopping" = "1" ]; then
    exit 0
fi
exit "$exit_code"
