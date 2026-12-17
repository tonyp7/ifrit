# Self-hosting

Docker Compose is the recommended way to run Ifrit. The repository's `docker-compose.yml` defines two
services:

- **app**: one container with nginx serving the web interface and reverse-proxying the API to the
  application server.
- **db**: a standard, unmodified PostgreSQL 19 container with a named volume (`ifrit-db`).

Uploaded files (the organization logo and project documents) live in a second named volume,
`ifrit-storage`, mounted at `STORAGE_ROOT` inside the app container.


## Get Prepared

There are two components outside of Ifrit that you may need:

**A database:** Ifrit's database is PostgreSQL. You may already have a database, containerised or not,
available for Ifrit. If this is the case, you will need to modify the connection string for the
database connectivity and databae environment variables accordingly.

**A reverse Proxy:** when using Ifrit for production, the containers should sit behind a reverse proxy (e.g. nginx, Traefik). This reverse proxy should carry TLS termination for the services. A few examples are given for ease of use.

Use a pre-built docker compose file available:

| Example | Description
|---|---|
| nginx-ifrit-database | A simple container with an attached containerised PgSQL
| nginx-ifrit-database-pagadmin | As above, but with an additional sidecar containing PgAdmin to manage the PostgreSQL database 


## Environment Variables

The compose file is accompanied by a `.env.example` file. Copy it to an actual environment file, before editing it, e.g.:

```shell
cp .env.example .env
```

See: [Configuration](configuration.md).

!!! warning
    These environment variables are critical to the app, and should be modified before starting.

## Start the app

Once the environment variables are set up you can simply run:

```shell
docker compose up -d
```

## Bootstrap Admin

A fresh instance of ifrit has no user. The first user (administrator role) can be created with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` as login by running:

```shell
docker compose exec app python -m scripts.seed_admin
```


## Releases and image tags

Ifrit follows [semantic versioning](https://semver.org). Each release is a `vX.Y.Z` tag on GitHub
and publishes a container image to the GitHub Container Registry:

| Image | What it is |
|---|---|
| `ghcr.io/tonyp7/ifrit:X.Y.Z` | An exact release. Recommended for production. |
| `ghcr.io/tonyp7/ifrit:X.Y` | The latest patch release of that minor version. |
| `ghcr.io/tonyp7/ifrit:X` | The latest release of that major version. |
| `ghcr.io/tonyp7/ifrit:latest` | The current state of `main`, which can be ahead of the last release. Not recommended for production. |

!!! note
    The examples of compose files in the docker/examples subfolder use :latest tag for simplicity. In production, it is strongly advise to pin the stack to an actual version number.

## Monitoring

Two URLs tell you how the app is doing. Neither needs a sign-in.

| URL | Answers | Use it for |
|---|---|---|
| `/api/health` | `200` as long as the app is running. It does not look at the database. | Deciding whether to restart the container. The image's own health check uses it. |
| `/api/ready` | `200` when the app can reach its database, `503` when it cannot or the database takes longer than 2 seconds. | Uptime monitoring and alerts. The reason for a `503` is in the container's log. |

Don't use `/api/ready` for anything that restarts the container: a restart does not bring a database
back.

## Backups

Back up both of these together:

1. **The database**:

    ```shell
    docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > ifrit-backup.sql
    ```

2. **The uploaded files**: the `ifrit-storage` volume (for example with
   `docker run --rm -v ifrit-storage:/data -v "$PWD":/backup busybox tar czf /backup/ifrit-storage.tgz -C /data .`;
   note that Compose prefixes volume names with the project name, check `docker volume ls`).

To restore, recreate the stack, load the SQL dump into the database and put the files back into the
storage volume. The application does not run as root: after you extract the files, the next start of
the container gives the application user the ownership of the volume by itself, so no manual
`chown` is needed.

## Upgrading

1. Read the [changelog](https://github.com/tonyp7/ifrit/blob/main/CHANGELOG.md) for the release you
   are moving to. If it says the PostgreSQL version changes, follow
   [Upgrading PostgreSQL](#upgrading-postgresql) instead of the steps below.
2. **Take a backup** (above).
3. Check out the new tag (or change the image tag) and run `docker compose up -d --build`.

Database migrations are applied automatically every time the container starts, so there is no
separate migration step. Migrations only go forward: to return to an earlier release, restore your
backup.

### Upgrading from 1.x to 2.0

2.0 changes the database in ways that cannot be undone, so the backup above is not optional:

- **Roles.** The *project admin* and *project manager* roles become one **manager** role, and every
  user who held either becomes a manager. See
  [Upgrading from separate project roles](guide/roles.md#upgrading-from-separate-project-roles).
- **Invoices.** The invoicing tables are added. Once an invoice has been issued the database cannot be
  taken back to 1.x, even by the application: restore a backup instead.
- **A bigger image.** The image now contains LibreOffice, which makes the invoice PDFs, so it is about
  1.07 GB instead of about 497 MB. Leave room for it when you pull the image, and allow roughly
  250 MB of memory for each PDF being made (at most two at the same time) on top of what the
  application already uses. If you build your own image, it must include LibreOffice, otherwise
  issuing an invoice is refused with a "PDF engine is not available" error.
- **Time zone.** Set [`TZ`](configuration.md#time-zone) to your organization's time zone before you
  issue invoices: it decides the date on an invoice and the year, month and day in its number.

### Upgrading from 2.x to 3.0

3.0 stops running the application as root inside the container. This is a breaking change for how
the container is published, so read this before pulling the new image:

- **The container listens on port 8080, not 80.** Change the right-hand side of the port mapping of
  the `app` service in your `docker-compose.yml` from `:80` to `:8080`, for example
  `"127.0.0.1:8081:8080"`. The host side (`8081`, or `80` in the root `docker-compose.yml`) is
  unchanged, so your reverse proxy keeps pointing where it did. If you keep the old mapping the
  site is unreachable (connection refused) until you fix it. Anything else that talks to the
  container directly, such as a health check of your own, must use 8080 too.
- **Hardening in the compose file.** The example files now also set `no-new-privileges`, drop every
  Linux capability and add back the three the container needs at start-up (`CHOWN`, `SETUID`,
  `SETGID`). Copy those lines into your own compose file. They are optional, the image works
  without them.
- **Existing uploads are handled for you.** The first start after the upgrade changes the owner of
  the storage volume to the application's user (uid 10001), and logs
  `giving ifrit ownership of /app/storage (one time)`. On a very large volume that can take a
  moment. Nothing else is touched.
- **A folder on the host instead of a volume** (a bind mount such as `./storage:/app/storage`) is
  repaired the same way, but the folder on the host then belongs to uid 10001, so your own user
  can no longer read or delete its files without `sudo`. Take host-side backups with `sudo`, or
  from inside the stack (`docker compose exec app tar ...`), or use a named volume.
- **If you start the container as another user** (`user:` in the compose file, or `--user`), the
  container cannot change the owner itself. Give your user the folder first, for example
  `docker run --rm -v ifrit-storage:/data busybox chown -R <uid>:<gid> /data` (for a host folder,
  `sudo chown -R <uid>:<gid> <folder>`). If you forget, the
  container stops at start-up and prints this exact command, instead of failing later on the first
  upload.
- **Stopping.** `docker stop` now shuts the application down cleanly: requests in flight get up to
  20 seconds to finish before the container exits. Docker kills a container after 10 seconds unless
  told otherwise, so make sure the `app` service in your compose file has `stop_grace_period: 30s`
  (the compose files in the repository do), or pass `--stop-timeout 30` to `docker run`.

### Upgrading from 3.x to 4.0

4.0 can refuse to start an installation that 3.x ran, so check the first two points **before** you
pull the new image. A start refused for either reason has changed nothing in your database. Take a
backup all the same: once 4.0 has started, you cannot go back to 3.x without restoring it.

#### A longer signing secret

4.0 refuses to start if `JWT_SECRET_KEY` is shorter than its algorithm needs: 32 bytes for `HS256`,
48 for `HS384`, 64 for `HS512`. This prints the length of the one you have, without showing it:

```bash
docker compose exec app printenv JWT_SECRET_KEY | tr -d '\n' | wc -c
```

If it is too short, put a new one in `.env` (`openssl rand -hex 32` makes one that is long enough
for all three). Changing the key signs everyone out.

#### Login emails that differ only by letter case

3.x treated `Bob@example.com` and `bob@example.com` as two different accounts. 4.0 treats them as
one, and cannot upgrade a database in which both are active: the container stops at start-up and its
log names the accounts. If that happens:

1. Start the release you were on again.
2. Under **Configuration → Users**, give one of the two accounts another email, or delete it.
3. Upgrade again.

#### Telling Ifrit about your reverse proxy

3.x counted every visitor behind a reverse proxy as the same client, so they all shared
one sign-in limit. The fix is in the compose file, not in the application, so **pulling a new image is
not enough**. If you keep your own compose file, add this under the `app` service's `environment:`:

```yaml
      FORWARDED_ALLOW_IPS: "127.0.0.1,${FORWARDED_ALLOW_IPS:-}"
```

Then add `FORWARDED_ALLOW_IPS=172.16.0.0/12` to your `.env` and run `docker compose up -d`. See
[`FORWARDED_ALLOW_IPS`](configuration.md#forwarded_allow_ips) for other setups.

## Upgrading PostgreSQL

The database container runs one PostgreSQL major version, and a newer major cannot open a database
written by an older one: the container exits at start-up and the application never comes up. A
release that moves the `db` service to a new major version says so in the changelog, and for that
release you move the data yourself, once. Releases that keep the same major version need none of this.
The steps below are for moving from PostgreSQL 18 to 19.

!!! warning
    Never run `docker compose down -v` for this. `-v` deletes every named volume of the stack,
    including `ifrit-storage`, which holds your uploaded files. Only the database volume is removed
    below, by name.

1. **Dump the database** while the stack still runs the old version, and check that the file is not
   empty. This is the same dump as in [Backups](#backups), and it is also your way back.

    ```shell
    docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > ifrit-backup.sql
    ls -l ifrit-backup.sql
    ```

    Back up the uploaded files as well, as described under Backups.

2. **Stop the stack** (without `-v`):

    ```shell
    docker compose down
    ```

3. **Remove the old database volume**, and only that one. Compose prefixes volume names with the
   project name, so look for the one ending in `ifrit-db`:

    ```shell
    docker volume ls | grep 'ifrit-db$'
    docker volume rm <name from the line above>
    ```

    Leave `ifrit-storage` alone.

4. **Switch to the new version** (check out the new tag, or change the image to `postgres:19`) and
   start only the database, so that the application does not start and create an empty schema before
   your data is back:

    ```shell
    docker compose up -d db
    ```

    Wait until `docker compose ps` shows `db` as healthy.

5. **Restore the dump** into the new database and check that your data is there:

    ```shell
    docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q' < ifrit-backup.sql > /dev/null
    docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) FROM users"'
    ```

    The restore stops at the first error instead of carrying on with a half-loaded database.

6. **Start everything**:

    ```shell
    docker compose up -d
    ```

To go back to the old version, put the previous image tag back, remove the database volume as in step
3, start `db` alone and restore the same dump into it.

## Security notes

- Generate a strong `JWT_SECRET_KEY` (at least 32 bytes for `HS256`, 48 for `HS384`, 64 for
  `HS512`; the application refuses to start with a shorter one) and keep `.env` out of version control and out of backups you
  share. Changing the key signs everyone out.
- Change `SEED_ADMIN_PASSWORD` after the first sign-in, or remove it from `.env` once the bootstrap
  administrator exists (the application still requires the setting to be present, so replace it
  with a long random value rather than deleting the line).
- Accounts are created by an administrator only. There is no self-registration and no
  self-service password reset: an administrator sets a new password for a user who forgot theirs.
