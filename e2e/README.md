# End-to-end tests

Playwright tests that drive the built application in a disposable stack: the production image and
an empty PostgreSQL database, on http://localhost:8090. Your development database is never touched.

You need Docker (running) and pnpm. Run every command from `e2e/`.

## Run the whole suite

```bash
pnpm install
pnpm test
```

This builds the image, starts the stack, creates the administrator, runs every test in a container
and removes the stack. The first build takes a while; later ones use Docker's cache. Arguments are
passed on to `playwright test`, for example `pnpm test tests/invoicing`.

## Start the stack and keep it

```bash
E2E_KEEP=1 pnpm test --project=setup
```

This does the same, but runs only the setup check and leaves the stack running.

To use the application yourself, open http://localhost:8090 and sign in as `admin@e2e.example`. The
password is `SEED_ADMIN_PASSWORD` in `docker-compose.e2e.yml`.

The stack serves the image as it was last built: run the command again after changing the
application.

## Run the tests in your browser

With the stack running, install the browser once:

```bash
pnpm exec playwright install chromium
```

Then run the tests from your machine:

```bash
# A window to pick tests, run them and look at the page at each step
pnpm exec playwright test --ui

# One test in a real browser window
pnpm exec playwright test tests/invoicing/prepare-draft --project=desktop-chromium --headed

# The same, advancing one action at a time
pnpm exec playwright test tests/invoicing/prepare-draft --project=desktop-chromium --debug
```

The tests are fast, so `--ui` or `--debug` is easier to follow than `--headed`.

Tests under `tests/global/` change settings shared by the whole instance. To run them alone, add
`--project=global --no-deps`; without `--no-deps` the whole suite runs first.

### Slow a test down

This is switched off. First uncomment the `launchOptions` line in `playwright.config.ts`. Then set
`E2E_SLOWMO` to the number of milliseconds to pause after each browser action, and lift the time
limit, which a slowed test would otherwise exceed:

```bash
E2E_SLOWMO=1000 pnpm exec playwright test tests/invoicing/prepare-draft --project=desktop-chromium --headed --timeout=0
```

The same works with `--ui`: start it with the variable set, then run the test.

## Stop the stack

```bash
docker compose -f docker-compose.e2e.yml --profile test down -v
```

This removes the containers and the database with everything in it.

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm format:check
```
