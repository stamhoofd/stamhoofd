# Observability in Stamhoofd

Stamhoofd uses [OpenTelemetry](https://opentelemetry.io/docs/languages/js/instrumentation/) for logs, traces and metrics. In frontend and backend libraries, use `@opentelemetry/api` with your package name as the instrumentation scope. Obtain the logger, tracer or meter once at module scope; the application owns collection and delivery.

## Logs: what happened?

Use a **message-only log** when a readable sentence is enough:

```ts
import { logs, SeverityNumber } from '@opentelemetry/api';

const logger = logs.getLogger('@stamhoofd/node-sql');

logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Connecting to the database' });
```

Use a **structured event** when someone needs to filter or compare occurrences. For example, when a query is slow, record its duration as a number:

```ts
logger.emit({
    eventName: 'database.query.slow',
    severityNumber: SeverityNumber.WARN,
    attributes: { elapsedMs },
});
```

Leave SQL, bindings and user data out of both forms. Request logs are the exception for a few identifiers: they carry the client address and the ids of the organization and the authenticated user (never an email address or name), so a request can be traced back to an account. A message-only log is not inherently local: [backend output configuration](../packages/node/observability/README.md#otlp-configuration) determines where records appear.

The message of a log in a request or cron job is also sent with its [exception reports](../packages/node/application/README.md#backend-exception-reporting), as a breadcrumb.

Use a fixed `eventName` when the identity of the event matters to a consumer or
query, such as filtering slow database queries. For routine progress and
diagnostics, emit a readable `body` with severity and any safe, bounded attributes.

Migration commands use the application logger for both the terminal and Better Stack.
Scripts and startup seeds use `logger.emit` with a readable `body` and safe attributes.
Script diagnostics follow the usual export threshold. Playwright buffers logs
per worker database until failure unless verbose mode is enabled.

Each file that runs through `Migration.runAll` emits `migration.started` and then
`migration.completed` or `migration.failed`, with `migration.progress` every 30 seconds while it is still
running. These events carry the migration filename (`migration.name`) and
`elapsedMs`. Failures include allowlisted diagnostic fields such as the error
type and code. Keep personal data and identifiers out of messages. Logs exclude SQL,
bindings and raw exceptions, except for the [message of a reported exception](../packages/common/errors/README.md).
Spans only include the [query text without values](../packages/node/database/README.md#tracing). Commands and startup seeds use `throwOnError: true`
so [backend exception reporting](../packages/node/application/README.md#backend-exception-reporting)
receives the original error rather than a generic failure. Startup seeds pass `kind: 'seed'` to
`Migration.runAll`, which labels their spans and events with `migration.kind`
set to `seed`. The default kind is `migration`.

In development, set `LOG_SLOW_QUERIES=1` for API warnings on queries over 75 ms
and full table scans. The API runs `EXPLAIN` on successful queries and warns
about full table scans on queries taking at least 20 ms.

### Mail, payments and authentication

Choose log fields where the outcome is known. For example, `email.delivery.failed`
records the delivery type after retries are exhausted, and `ses.notification.failed`
records the queue role and whether parsing or handling failed. Exclude message content,
addresses, headers, payment amounts, provider fields, tokens and application IDs from
these OpenTelemetry records.

Provider HTTP status and fixed classifications such as error type are useful log
attributes. Use `errorDiagnostics(error)` from `@stamhoofd/common-errors` to extract
them from exceptions. Do not print SDK responses, raw exceptions, request URLs,
signed values or loaded models. The exception is a failed Payconiq request: the log
has the first 1000 characters of the response, because the HTTP status alone doesn't explain why.
Delivery callbacks and provider callers still get the original errors; these paths
are separate from logging.

## Traces: which operation took time?

A span measures one operation within a trace. Keep it active while the work runs so nested operations can appear as child spans.

Use `@instrument` when a span covers a whole method and `withSpan` for a block within it. Pass the package’s tracer to preserve its instrumentation scope. See [OpenTelemetry decorators](../packages/common/opentelemetry-decorators/README.md#choose-a-span-boundary) for examples and when to manage a span’s lifetime explicitly.

The [local `stam dev` waterfall](../shared/cli/README.md#development-logs-and-status)
shows request duration and the time spent on each query, named after its operation
and table (`SELECT payments`). Use `--trace-detail full` to see all captured spans.
It doesn't show the query text, which is only on exported spans.

A slow-query warning emitted inside an active span can carry its trace and span IDs, so someone investigating the warning can find the surrounding request. Emit the warning and record metrics even when the trace isn’t sampled.

Migration runs trace migration history setup (`migration.prepare`), file and
history discovery (`migration.discover`), and each migration that executes
(`migration.execute`). The execution span includes the write to migration history,
so a migration only reports completion once that write succeeds. MySQL
query spans remain children of the active phase or execution span.

## Metrics: how often does it happen?

A counter aggregates occurrences across operations. Create it once, then increment it each time the work succeeds:

```ts
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import type { Counter } from '@opentelemetry/api';

let completedQueries: Counter | undefined;
onApplicationMeter((meter) => {
    completedQueries = meter?.createCounter('stamhoofd.sql.queries.completed');
});

// After a query completes successfully:
completedQueries?.add(1);
```

Use a histogram instead when the question is “how long do queries usually take?” Recording a measurement does not upload it; the application must configure collection for that meter.

## Heartbeats: did scheduled work finish on time?

Send a success heartbeat only after the scheduled work completes. For a backup, the order matters (pseudocode):

```ts
await storeBackup();
await sendSuccessHeartbeat(heartbeatUrl);
```

Keep the heartbeat out of `finally`: if storage fails, the monitor should see the same missing success as it would if the job never ran.

## Exception reports: which unexpected failures recur?

Keep request payloads and user data out of reports. See the [exception report contract](../packages/common/errors/README.md) for capture rules and what gets sent.

### Backend

Use `SimpleError` for an expected rejection. Let unexpected errors reach the request handler:

```ts
const existing = await Organization.getByURI(uri);
if (existing) {
    throw new SimpleError({
        code: 'name_taken',
        message: 'An organization with the same name already exists',
        field: 'name',
    });
}

await organization.save();
```

A taken name produces a validation response and no exception report. If the lookup or save throws an unexpected database error, the request handler returns a generic 500 and, when reporting is enabled, submits one report to Better Stack Errors. Catching that error just to log it and throw a `SimpleError` hides the original failure: `SimpleError` is excluded even when its status is 500. An ERROR log alone does not create an exception report.

Report an unexpected failure where the code decides to continue. For example,
an invoice has already been sent, but saving its number on the billed charges
fails. Retrying the whole operation could send a duplicate invoice. Report the
failed update so someone can repair the charges.

```ts
import { reportException } from '@stamhoofd/common-errors';

try {
    await ApplicationFeeService.setProviderInvoiceIdsForSettlementCharges(payments, invoice);
} catch (error) {
    void reportException({
        error,
        boundary: 'backend.invoice.stamp_charges',
        logger,
        body: 'Invoice sent, but saving its number on the billed charges failed',
    });
}
```

Use a fixed boundary and report the original exception before converting it to feedback.
If a required resource is missing and nothing threw, create an `Error` with a safe
message at the point of failure. Error messages are sent as written, to both Better Stack
Errors and the logs.

Log warnings with `logger.emit()`, not `reportException()`. If expected skips or
intermediate retry attempts need a log, use WARN or below. Report an unexpected
failure only after retries are exhausted. `reportException()` already emits an
ERROR log. Pass `body`, `eventName` and `attributes` to it instead of logging
separately. Set `severityNumber: SeverityNumber.FATAL` when the failure stops
the application. The [shared lint rule](../shared/eslint/README.md) enforces
this convention across production code.

### Frontend

**Let Vue click and submit handlers propagate failures.** Return or await the work so Vue can handle a rejection. Use `finally` for cleanup, such as resetting a saving flag. See [Form errors](frontend/view-apis.md#form-errors) for wiring feedback to a form and its inputs.

API rejections and connection failures produce feedback without a browser exception report; recognized cancellations stay silent. For an unexpected `Error`, Vue shows a safe message in the form (or a toast without a registered form) and reports the original error once when browser reporting is enabled. Don’t report an error locally and then rethrow it.

**Catch an error when the view can continue.** Use `errors.handle({ error })` to preserve field feedback, for example when a restored draft needs corrections but the rest of the form can still load. Supply a translated `message` when the user needs to know which part of an action succeeded:

```ts
await submitCharge();

try {
    await refreshSummary();
} catch (error) {
    errors.handle({
        error,
        message: $t('De aanrekening is gelukt, maar het overzicht kon niet worden bijgewerkt.'),
    });
}
```

Here a timeout and a frontend `TypeError` produce the same summary notice, but only the `TypeError` is reported. Pass the original caught value unchanged. See the [TSDoc for `FormErrors.handle`](../frontend/shared/components/src/errors/useErrors.ts) for how it selects user feedback and decides whether to upload an exception.

## Node diagnostics channels: who needs to react?

Use a [Node diagnostics channel](https://nodejs.org/api/diagnostics_channel.html) when another component in the same process needs to act on a notification. For example, the lifecycle integration publishes an event when the API is ready:

```ts
import { channel } from 'node:diagnostics_channel';

const lifecycle = channel('stamhoofd.application.lifecycle');
lifecycle.publish({ service: 'api', event: 'ready' });
```

In a Stamhoofd service, call [`lifecycle.ready(server)`](../packages/node/observability/README.md) to wait for the server to listen and publish readiness. A log reports readiness to an operator; the [`stam dev` listener](../packages/node/dev-tools/src/application.ts) forwards the notification to the supervisor even when telemetry is disabled.
