# Running a Node application

An `Application` is a name and a `start` function. Export the application without starting it. The launcher chooses how to run it.

```ts
import { createServer } from 'node:http';
import type { Application } from '@stamhoofd/node-application';

export default {
    name: 'example',
    async start(lifecycle) {
        const server = createServer((_req, res) => res.end('OK'));
        server.once('close', () => void lifecycle.close());
        server.listen(3000);
        await lifecycle.ready(server);
    },
} satisfies Application;
```

`ready(server)` waits until the server is listening. A worker can call `ready()` without a server. Call `close()` after graceful cleanup. If startup throws, the runner records the failure, flushes telemetry and rethrows.

## One API, two runners

A backend exports its application from `src/application.ts` (see the [API example](../../../backend/app/api/src/application.ts)). Both runners load the default export from the compiled module. Neither runner depends on the API.

```sh
# Equivalent commands, from the app's directory with the chosen runner on PATH:
stam-run-development ./dist/src/application.js
stam-run-production ./dist/src/application.js
```

- **`stam dev backend`** resolves the [development executable](../application-development/bin/run.js) from the CLI's own dependencies and runs it inside the supervised child. Logs go to the terminal, even when OTLP endpoints are set.
- **DevOps / PM2** executes the [production executable](../application-production/bin/run.js) from the deployed workspace, with the service's Node heap flags and working directory.

To migrate another backend, default-export its `Application` and ensure its build produces `dist/src/application.js`. There are no per-service launcher files, manifests, or runner-selection flags. Both commands expect this path; they do not fall back to `dist/index.js`.

The runtime emits `application.ready` and `application.stopped` at INFO and `application.startup.failed` at FATAL. The runner records `application.unhandled` at FATAL on an uncaught exception or unhandled rejection. Before exiting with status 1 it prints one bounded diagnostic to stderr and flushes telemetry. The PM2 writer skips the duplicate fatal lifecycle record; the remote log still gets it when configured.

Fatal handlers call `reportException` once. The local stderr subscriber handles
fatal throws even when the thrown value is not an `Error`. The optional Sentry
reporter accepts unexpected `Error` objects only. If a previously reported error
becomes fatal, the runner logs the escalation with the original event ID and
flushes the SDK without submitting a second exception. Fatal exit waits at most
1.5 seconds for exception delivery, independently of the telemetry flush.

The runner leaves `SIGINT` and `SIGTERM` handling to the application. On Unix,
if the application handles `SIGTERM`, finishes cleanup and exits with code `0`,
the supervisor sees a normal exit. Without a handler it sees termination by
`SIGTERM` instead. `SIGKILL` cannot be handled, so cleanup and telemetry delivery
cannot run in response. Check the supervisor's signal and restart history, and
confirm suspected out-of-memory kills in host or container events.

## Production OTLP configuration

The production runner writes formatted application logs to stdout in emission
order at every severity. Direct runner diagnostics use stderr. Local output includes
periodic CPU and memory samples at DEBUG.
Requests and jobs do not wait for these writes or for the
collector. If local output stalls, up to 512 records can wait; a warning counts
skipped records when output resumes. Shutdown gives the writers and exporters
the same two-second deadline.

To keep local logs and turn off remote export, unset the OTLP endpoint variables.
`OTEL_SDK_DISABLED=true` turns off both paths. Direct fatal stderr diagnostics
remain available.

Logs and traces use HTTP/protobuf and are enabled independently:

| Variable                             | Behavior                                                                                                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Explicit collector trace URL, including the path (e.g. `http://127.0.0.1:4318/v1/traces`).                                                                                         |
| `OTEL_EXPORTER_OTLP_ENDPOINT`        | Collector base URL used for traces if the trace-specific URL is unset. The exporter appends `/v1/traces`.                                                                          |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`   | Explicit collector log URL (e.g. `http://127.0.0.1:4318/v1/logs`). Sends INFO and higher, independently of trace sampling.                                                         |
| `OTEL_TRACES_SAMPLER`                | Defaults to `parentbased_traceidratio`. `parentbased_always_on` and `parentbased_always_off` override the decision for roots only. Child spans follow their parent's sampled flag. |
| `OTEL_TRACES_SAMPLER_ARG`            | Root ratio between `0` and `1`, inclusive. Unset, blank or invalid values use `0.1` (10%).                                                                                         |

Export requests have a 1.5-second timeout per signal; application shutdown waits up to
two seconds for both exporters to flush. For production, set the endpoints to the
collector. The collector owns onward routing and vendor credentials.
For exported logs, the production runner fills missing `severityText` from
`severityNumber` (`INFO`, `WARN`, `ERROR` or `FATAL`) and preserves the numeric severity.
It exports `eventName` only as the searchable `event.name` attribute in Better Stack.
The message column shows the log body, followed by the `exception.message` of a reported exception,
for example `Payment check failed Mollie: Missing payment`. Without a body, the
event name takes its place, except for the default `exception.reported`, which shows only the message.

The standalone API and statistics migration commands use `runMigrationCommand` to
trace the entire run, including environment loading, and flush before exiting.
The terminal and Better Stack consume the same lifecycle events. The production exporter
accepts logs from INFO upwards. This is temporary; before, only migration lifecycle events were
accepted below WARN.
The commands use `api-migrations` and `statistics-syncer-migrations`.
Startup seeds use the API's SDK with `migration.kind=seed`.
With backend exception reporting enabled, unexpected failures reach Better Stack
Errors as `backend.migration` or `backend.seed` with the original error and run
trace ID. Standalone commands wait up to one second for SDK delivery before
flushing logs and traces and exiting.
The development server and test fixtures call the migration functions directly
and use their caller's telemetry configuration.

Set `STAM_METRICS_PORT` in the production runner to expose `/metrics` on
loopback. The `stamhoofd.nodejs.event_loop.delay` gauges report the mean
(`.mean`), maximum (`.max`) and 99th percentile (`.p99`) delay in milliseconds
per process since the previous scrape. [Node's monitor](src/metrics.ts) samples
every 10 ms, so a 35 ms interval represents 25 ms of delay. A scrape with no
samples omits these gauges.

Compare `.max` with `.p99` to distinguish an isolated pause from repeated
delays. Read `.p99` per instance; averaging percentiles across replicas
doesn't give a service-wide percentile.

The application-owned meter records pool checkout and driver
duration independently of trace export or sampling.

## Backend exception reporting

Set `STAM_ERRORS_ENABLED=1` and provide `STAM_ERRORS_DSN`, `STAM_ERRORS_BRAND`,
`STAM_ERRORS_RELEASE`, and `STAM_ERRORS_ENVIRONMENT` at runtime. The release must
match the build whose private source maps were uploaded. If reporting is enabled
and a required setting is missing or blank, the runner prints the missing
setting names to stderr and continues startup without exception delivery.

To count affected users, set `STAM_ERRORS_HMAC_KEY` to a dedicated random secret
(at least 32 random bytes, encoded as hex) shared across API replicas. Without it
the API omits identity fields. Changing the key resets counts across releases.
The API uses HMAC-SHA256 scoped by brand and environment for `user.id` and the
`organization` tag. `user:` IDs identify the acting account. Without an account,
`anonymous:` IDs use the client IP and User-Agent and rotate at UTC midnight.
They estimate visitors, not people; missing IP or User-Agent means no anonymous ID.
Neither identifier contributes to error grouping.

Use the same release identifier in `STAM_ERRORS_RELEASE` and OTLP
`service.version`, and match `STAM_ERRORS_ENVIRONMENT` to OTLP
`deployment.environment.name`. When an OpenTelemetry span is active, the exception
includes its trace and span IDs in `contexts.trace`. Use the trace ID to find related
logs and sampled spans. Reporting also marks the active span with
`stamhoofd.exception.reported=true` so a tail sampler can retain a recovered failure
without copying the exception message into the trace. Otherwise correlate by deployment, service and time.

An exception in a request or cron job also carries up to 50 of its latest logs (INFO or
higher) as breadcrumbs. They hold the time, level, instrumentation scope, message and a
[fixed list of attributes](../application-production/src/breadcrumbs.ts), such as the HTTP
status of a provider. Other attributes stay in the logs: they include the client address,
organization and user ids, and provider responses.

Exception fingerprints include the release,
so the same defect can open separate groups after a deploy. To compare them, filter
by service, boundary and error type across both releases, then compare the original
source locations resolved with each build's private maps.

For links from stack frames to GitHub, [connect the repository in Better Stack](https://betterstack.com/docs/errors/integrations/github/)
and select `stamhoofd/stamhoofd` under **Errors → Applications → Configure → Connect repository**.
The private maps use repository-relative paths. For a release such as
`v2.164.1+a1b2c3d4`, use the commit after `+` to inspect the deployed revision:
`https://github.com/stamhoofd/stamhoofd/blob/a1b2c3d4/<path>#L<line>`.

See [Verify application telemetry delivery on staging](https://github.com/stamhoofd/devops/blob/main/verify-application-telemetry.md).
