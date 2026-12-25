# Stamhoofd backend application

To run, make sure you set your environment variables.

You can create a `.env` file:

```
# Database
DB_HOST=localhost
DB_USER=root
DB_PASS=root
DB_DATABASE=stamhoofd

# SMTP server (for sending emails)
SMTP_HOST=email-smtp.eu-west-1.amazonaws.com
SMTP_USERNAME=xxxx
SMTP_PASSWORD=xxxx
SMTP_PORT=xxxx
```

## Setup

From the repository root, install dependencies and run the migrations to setup the database.

```bash
pnpm install
pnpm run build:shared
pnpm --dir backend/app/api run migrations
```

## Running

From the repository root:

```bash
pnpm stam dev backend
```

The API exports `@stamhoofd/backend/application`. See [One API, two runners](../../../packages/node/application/README.md#one-api-two-runners) for the development and PM2 entry points and their dependencies.

Leave `STAMHOOFD_API_ROLE` unset for the original combined process. For multiple
replicas, set the process environment to `STAMHOOFD_API_ROLE=api` on each HTTP
server and `STAMHOOFD_API_ROLE=worker` on exactly one separate process. The worker
opens no HTTP listener and owns unique index reconciliation, pending email recovery,
seeds and cron scheduling. `CRONS_DISABLED` only disables cron dispatch.

Start the worker first on a fresh database. Readiness does not wait for seeds;
successful seeds unlock cron dispatch. Stop the old worker (including any combined
process) before starting its replacement. There is no worker election or fencing.

## Workflow traces

Organization traces separate scope resolution, authentication and assembly.
Assembly contains the period/group and webshop-preview stages. Invoice PDF
traces separate the authenticated renderer call, storage upload and invoice
save. Stages use the active trace when available and start a new trace
otherwise. They use fixed names and omit document, credential and organization
data.

## Testing

### Two API processes

Run `pnpm stam test api pair.test.ts` from the repository root. See
[the session test](tests/processes/pair.test.ts) and [its scenario](tests/processes/session.ts).
Create fixtures as usual, then call `startPair()` inside a test. Each child uses the
production router and middleware on a private loopback port, with its own pool,
queues and memory. The parent owns the managed test database. The fixture skips
startup checks, seeds, cron dispatch, recovery and boot-time listeners.

```ts
const { a, b } = await startPair(new URL('./session.ts', import.meta.url));
const request = Request.buildJson('GET', '/user', organization.getApiHost());
const first = a.request(request, token);
const hit = await a.waitFor('before authentication');
expect(await b.request(request, token)).toMatchObject({ status: 200 });
hit.release();
expect(await first).toMatchObject({ status: 200 });
```

Use unversioned paths for the current version. Responses contain the HTTP status,
headers and body (parsed JSON or a `Buffer`). In the scenario's `setup({ side, pause })`,
wrap an operation or install a provider mock in the child. `await pause(name, data)`
sends JSON data to the parent and waits for that hit's release. Never include secrets.
Email and object storage are mocked locally; Nock blocks unmatched outbound HTTP.
Use `await pair.a.kill()` for a crash and `await pair.restart('a')` to replace
the process. Read `pair.a` again after replacement. Test cleanup kills both children,
including paused requests. Startup has a 20-second deadline for loading API
sources in both forks. Requests and barriers default to 10 seconds. Allow at
least 30 seconds for a test with restarts.

### Rehearsing a rollback

`pnpm stam test api rollout.test.ts` replaces B twice while A stays live.
By default both replacements use the current checkout. To run the first
replacement against an earlier release, use a trusted checkout containing
the process fixture. Run `pnpm stam test api pair.test.ts` there first to
prepare its shared packages, then run from the new checkout:

```sh
STAMHOOFD_TEST_PREVIOUS_CHECKOUT=/absolute/path/to/previous pnpm stam test api rollout.test.ts
```

The old child uses its own API sources, loader and built dependencies against
the new checkout's managed test schema. This exercises session reads and
logout across versions. It skips boot and does not run old migrations.

The separate drain test boots two HTTP replicas, sends SIGTERM with a
request in flight and checks that the surviving replica can serve a burst
of reads with a two-connection pool.

The overlap test starts three HTTP replicas and one worker. It fills all
four two-connection pools, checks that a third checkout queues in each
process, then releases the connections and kills one replica. Both remaining
replicas must still serve the same authenticated session.

Size `DB_CONNECTION_LIMIT` per process for the peak overlap during rollout.
For example, with four HTTP processes during replacement and one worker,
a limit of 30 allows up to 150 connections. On a 200-connection server that
leaves 50 for other pools, migrations and operations. Zero means unlimited.
Watch [pool usage and wait times](../../../packages/node/database/README.md)
under representative load before choosing a production limit.

### Running tests

From the repository root:

```bash
pnpm stam test api
```

## Payment provider requests

`stamhoofd.payment.provider.request.duration` measures outbound HTTP attempts in
milliseconds. Group by `provider` and `outcome`. The histogram count
includes each SDK retry and each page of a settlement walk. A 503 followed by a
200 adds one `server_error` and one `success`, even if saving the result fails.
HTTP success does not mean the customer paid.

Stripe and Mollie SDK timings stop at response headers. Axios timings include
reading the response body. Native HTTPS calls report the first observed outcome;
local database work and time between retries are excluded. Each provider's
histogram combines all routes. No URL, payment ID or error message is recorded.
