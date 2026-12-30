# Shortline

[![Checks](https://github.com/abdullah-live/url-shortener/actions/workflows/ci.yml/badge.svg)](https://github.com/abdullah-live/url-shortener/actions/workflows/ci.yml)

![Shortline](docs/banner.svg)

A URL shortener with click statistics, built with Angular, NestJS, PostgreSQL and Redis.

**Create and manage links**

![The page "My links": a form for a new short link, and a list of links](docs/screenshots/1-links.png)

**See the clicks of a link**

![The statistics of a link: clicks per day, countries, devices, websites and a QR code](docs/screenshots/2-statistics.png)

Both pictures show sample data.

**Status:** finished. This is a portfolio project that runs on your own computer. You can create, edit, search, pause and delete short links, with custom names and expiry
dates. Redirects use a Redis cache. Each link has a page with its clicks per day, countries, devices, websites and
a QR code. Rate limits, link checks, invite codes, a demo account and account deletion protect the
service.

**Speed:** 700 redirects per second for 10 minutes on a laptop, 95% of them within 5 ms. The target of
1,200 per second is **not** met on this laptop. See [Load test results](#load-test-results).

## How it works

```mermaid
flowchart LR
  visitor([Visitor]) --> caddy[Caddy]
  user([Signed-in user]) --> caddy
  caddy -->|pages| web[Angular app]
  caddy -->|short links and API| api[NestJS API, 2 processes]
  api <-->|1. look up the link| cache[(Redis cache)]
  api <-->|2. only if it is not in the cache| db[(PostgreSQL)]
  api -->|3. record the click| queue[(Redis queue)]
  queue --> worker[Worker]
  worker -->|saves clicks in groups| db
  db --> backup[Daily backup]
```

A click on a short link is answered from the cache if possible, with a `302` redirect. The click goes into a
queue, and a separate worker saves it, so visitors never wait for the statistics. If Redis stops, redirects
continue with PostgreSQL alone. If PostgreSQL stops, links in the cache still work.

## Start

You need Docker with Compose.

1. Copy `.env.example` to `.env`.
2. Run `docker compose up --build`.
3. Open <http://app.localhost:8080> and create an account, then a short link.
   Short links open at `http://go.localhost:8080/<code>`.
4. If something does not work, open <http://app.localhost:8080/status>. All three parts should say "Running".

Stop it with `Ctrl+C`. Your data is kept.

If port 8080 is already in use, change `HTTP_PORT` in `.env`, and use the new number in the addresses above.

If Docker runs inside WSL on Windows, put `wsl` in front: `wsl docker compose up --build`.

## Settings

All of them are in `.env` and can stay empty. Run `docker compose up -d` after a change.

> [!WARNING]
> **If `INVITE_CODES` is empty, everyone who can open the app can sign up.** This is fine on your own
> computer, where only you can open it. Set at least one code before you make the app public.

| Setting             | What it does                                                             |
| ------------------- | ------------------------------------------------------------------------ |
| `INVITE_CODES`      | Only people with one of these codes can sign up. Empty: everyone can.    |
| `DEMO_SITES`        | Switches the demo account on. It can link only to these websites.        |
| `CONTACT_EMAIL`     | Shown on the privacy page, also for reporting bad links                  |
| `SAFE_BROWSING_KEY` | Checks new links with Google Safe Browsing (only for non-commercial use) |

Google's check is not perfect. It can miss a dangerous website, or warn about a safe one.

The demo account is reset every day at 03:00 UTC, and each time the worker starts.

## Load test results

Measured with [k6](https://k6.io). A few links get most of the clicks, as in real life.

| Redirects per second   | Runs | Median       | 95% within     | 99% within     | Failed | Not sent in time |
| ---------------------- | ---- | ------------ | -------------- | -------------- | ------ | ---------------- |
| 700, 1 min             | 3    | 2.4 - 2.7 ms | 5 - 8 ms       | 8 - 58 ms      | 0      | 0                |
| 700, 10 min            | 1    | 2.0 ms       | **5 ms**       | 9 ms           | 0      | 0                |
| 1,200, 1 min           | 3    | 3.8 - 4.3 ms | **22 - 81 ms** | 54 - 317 ms    | 0      | 0 - 0.6%         |
| 1,200, 10 min          | 1    | 27 ms        | **422 ms**     | 6.9 s          | 0      | 9.2%             |
| 1,200, 1 min, no cache | 2    | 10 - 11 ms   | 223 - 276 ms   | 741 - 1,464 ms | 0      | 0.7 - 0.8%       |

**Test setup:** 29 December 2026, 5 million links, one laptop with an Intel Core i5-8350U (4 cores) and 16 GB
of memory. The load generator, the app and the databases all ran on this laptop.

At 700 per second for 10 minutes, all 420,000 redirects were answered and all 420,000 clicks were saved.

**Missed target:** 1,200 per second, with 95% within 50 ms. Only 1 of 5 runs with a filled cache met it (the
fifth one is in the report below), and the 10-minute run was far away from it. The processor was the limit, because the test tool runs on the same
laptop. These numbers describe this laptop, not a server.

What happens when a part fails, at 800 redirects per second:

| Test                   | Runs | Redirects per run | Failed      | Clicks lost   |
| ---------------------- | ---- | ----------------- | ----------- | ------------- |
| One API process killed | 3    | 32,001            | 0           | 5 - 14        |
| Redis stopped halfway  | 2    | 48,001            | 0           | 3,501 - 3,602 |
| Worker killed 5 times  | 2    | 31,880 - 32,001   | 0           | 0             |
| PostgreSQL restarted   | 2    | 31,281 - 31,915   | 899 - 1,150 | 0             |

A killed API process loses the clicks of its last moment, because it sends them to Redis ten times per
second. While Redis is stopped, each API process keeps up to 10,000 clicks in memory and drops the others.

All tests, the reasons and the limits of these numbers are in [docs/LOAD_TESTS.md](docs/LOAD_TESTS.md).

To run them again, stop the normal system first. The tests use their own copy with its own data:

```
npm run load -- start
npm run load -- test warm-cache 700 60
npm run load -- stop
```

## Limits for searches and statistics

Every user can make 60 searches and 60 statistics requests per minute, and a search can have 100 characters.
Both use their own database connection, and PostgreSQL stops a query after one second. So they cannot take
the connections that redirects need. Several accounts together can still make searches or statistics slow or
answer "try again later". A fix for that would need a search index and a limit for the whole service.

## Block a link or a website

```
docker compose exec api node dist/main.admin.js block-link <code>
docker compose exec api node dist/main.admin.js block-domain <domain> [reason]
```

`unblock-link` and `unblock-domain` undo this. A blocked domain stops new links, also to its
subdomains. Links that exist already keep working until you block them one by one.

A blocked or deleted link stops at once. If Redis fails at that moment, visitors can still see the old state.
The worker then tries again every second until Redis has the change. Links of a deleted account stay closed
for ever, also after `unblock-link`.

## Known limits

A security check of the code found these smaller problems. They are fine for a project on one computer, but
should be solved before a public service uses this code.

**Accounts**

- The app sends no emails, so it cannot check who owns an address. Someone can sign up with the address of
  another person, who then cannot use it.
- The sign-up page says when an email already has an account.
- After 10 sign-in attempts for one email, everyone has to wait up to 15 minutes, also the real owner. This also
  blocks deleting the account.
- While the API skips Redis for a moment, each API process counts sign-in attempts from zero. An attacker
  then gets some more guesses.

**Links and clicks**

- Many guesses at the same moment avoid part of the limit for unknown codes. Do not use a short link to keep
  something secret.
- The list of misleading names, such as `paypal`, is easy to avoid, for example with `pay-pal`.
- Browsers and scripts can send any website as the origin of a click. Many invented names make the
  statistics of a link slow and the database bigger.
- With Google Safe Browsing switched on, a few accounts can use up its daily limit. Then nobody can create
  links until the next day.

**Running it**

- After a restore, the custom names of links that were created after the backup are free again. Another user
  could take them.

## Metrics

`docker compose --profile metrics up -d prometheus` starts Prometheus. Then open
<http://localhost:9090/alerts> to see the alerts, for example when the click queue grows or the nightly
job fails. Prometheus shows alerts but does not send messages.

## Backups

The `backup` container saves the database once a day into the folder `backups` and keeps the files for
14 days. They contain email addresses, so only the owner of the project folder can read them. Copy them to
another drive from time to time: they do not help if this drive breaks.

```
npm run restore                 # shows the backups
npm run restore -- <file>       # puts one back
```

On a Windows drive, Windows decides who can read the files, not Docker. If other people use the computer,
run this once in PowerShell, in the project folder:

```
icacls backups /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F"
```

The restore stops the system for a moment. Everything from after the backup is lost, but accounts that
were deleted since then stay deleted. The database from before is only renamed. If all is well, remove it
with the name that the restore has printed:
`docker compose exec postgres psql -c 'DROP DATABASE <name>'`.

## Countries

Without extra setup, the country of every click is saved as `unknown`. To find real countries:

1. Create a free [MaxMind account](https://www.maxmind.com/en/geolite2/signup) and a licence key.
2. Put the account ID and the key into `.env`.
3. Run `docker compose --profile geoip up -d geoip`. It downloads the file and keeps it up to date.
   The API finds it within an hour, or at once after `docker compose restart api`.

This product includes GeoLite Data created by MaxMind, available from <https://www.maxmind.com>.

## Checks

These need Node.js 22 or newer. The install adds the exact Node.js version to this project only.
If your own version is older than that, `npm install` shows the warning `EBADENGINE`. You can ignore it.

| Command                    | What it does                                              |
| -------------------------- | --------------------------------------------------------- |
| `npm install`              | Installs the tools and the Git commit check               |
| `npm run check`            | Formatting, code rules, secret scan, tests and builds     |
| `npm run test:integration` | Tests with a real, empty PostgreSQL and Redis in Docker   |
| `npm run test:browser`     | One full story in a real browser, and a check of the logs |
| `npm run test:restore`     | Loses a whole database and restores it, with its own data |
| `npm run test:alerts`      | Tests the alert rules                                     |
| `npm run smoke`            | Checks the running system from outside (start it first)   |

Before each commit, a check stops secrets, `.env` files and private notes. GitHub runs `npm run check` and the
integration tests for every push to `main` and every pull request.

## Design

The app has a light and a dark theme. It follows the setting of your system, and a button in the header
switches to the other theme. The fonts are DM Sans and IBM
Plex Mono (SIL Open Font License), and the icons come from Lucide (ISC licence). All of them are part of the
app, so the browser asks no other website for them. The licences are in `apps/web/public/licenses`.

## Folders

| Folder        | Content                                                   |
| ------------- | --------------------------------------------------------- |
| `apps/server` | NestJS API, worker, database migrations                   |
| `apps/web`    | Angular app. The look is in `src/styles` and `src/app/ui` |
| `load-tests`  | k6 scripts                                                |
| `infra`       | Dockerfiles and Caddy settings                            |
| `scripts`     | Commit check and system check                             |
| `docs`        | Load test report, and pictures for this page              |

## Licence

The code is under the [MIT licence](LICENSE). The fonts and icons keep their own licences, which are in
[apps/web/public/licenses/](apps/web/public/licenses/).
