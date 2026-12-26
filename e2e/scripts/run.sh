#!/usr/bin/env bash
# Builds the disposable stack, seeds the administrator, runs the tests and removes everything.
# Arguments go to `playwright test`. Set E2E_KEEP=1 to leave the stack up afterwards.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -x node_modules/.bin/playwright ]; then
    echo "run.sh: dependencies are missing, run 'pnpm install' in e2e/ first" >&2
    exit 1
fi

E2E_UID="$(id -u)"
E2E_GID="$(id -g)"
export E2E_UID E2E_GID

compose() {
    docker compose -f docker-compose.e2e.yml --profile test "$@"
}

cleanup() {
    status=$?
    if [ "${E2E_KEEP:-}" = "1" ]; then
        echo "run.sh: stack kept; remove it with:" >&2
        echo "  docker compose -f e2e/docker-compose.e2e.yml --profile test down -v" >&2
    else
        compose down -v --remove-orphans
    fi
    exit "$status"
}
trap cleanup EXIT

compose up -d --build --wait app db
compose exec -T app python -m scripts.seed_admin
compose run --rm playwright "$@"
