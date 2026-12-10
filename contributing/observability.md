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

Leave SQL, bindings and user data out of both forms. A message-only log is not inherently local: [backend output configuration](../packages/node/observability/README.md#otlp-configuration) determines where records appear.

Use a fixed `eventName` when the identity of the event matters to a consumer or
query, such as filtering slow database queries. For routine progress and
diagnostics, emit a readable `body` with severity and any safe, bounded attributes.

Migration commands write operator output through `MigrationOutput`. A quiet run
discards successful progress and replays it on failure. Startup seeds keep progress
quiet.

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
signed values or loaded models.
Delivery callbacks and provider callers still get the original errors; these paths
are separate from logging.

## Traces: which operation took time?

A span measures one operation within a trace. Keep it active while the work runs so nested operations can appear as child spans.

Use `@instrument` when a span covers a whole method and `withSpan` for a block within it. Pass the package’s tracer to preserve its instrumentation scope. See [OpenTelemetry decorators](../packages/common/opentelemetry-decorators/README.md#choose-a-span-boundary) for examples and when to manage a span’s lifetime explicitly.

The [local `stam dev` waterfall](../shared/cli/README.md#development-logs-and-status)
shows request duration and the time spent acquiring a database connection
(`mysql.acquire`) and executing a query (`mysql.execute`). Use `--trace-detail full`
to see all captured spans.

A slow-query warning emitted inside an active span can carry its trace and span IDs, so someone investigating the warning can find the surrounding request. Emit the warning and record metrics even when the trace isn’t sampled.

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

### Linux process memory attribution

With application Prometheus metrics enabled (`STAM_METRICS_PORT`), set
`STAM_METRICS_LINUX_MEMORY=1` at process startup to add two Linux-only gauges,
in bytes:

- `stamhoofd.process.proportional.resident.memory.bytes`: Linux `Pss`, which
  counts private resident pages and a proportional share of shared resident
  pages.
- `stamhoofd.process.private.resident.memory.bytes`: Linux `Private_Clean` plus
  `Private_Dirty`, the resident memory accounted as private to this process.

Both exclude swap and explicit hugetlb pages. Each refresh reads
[`/proc/self/smaps_rollup`](https://docs.kernel.org/filesystems/proc.html) once.
The kernel reports `kB`; each unit is 1,024 bytes.
The kernel still walks page tables, which can be costly for large processes,
so sampling is opt-in. The read is asynchronous, overlapping scrapes share a
refresh, and results are reused for 60 seconds after each attempt. A scrape that
triggers a refresh waits for it. Missing or unreadable values are omitted until
a successful sample; no reads occur on other platforms or between scrapes.

### Checkout submissions

`stamhoofd.checkout.attempts` counts decoded requests entering `PlaceOrderEndpoint`
or `RegisterMembersEndpoint`, including requests refused by the handler. Each settled
attempt increments `stamhoofd.checkout.outcomes` once. The only labels are `flow`
(`webshop` or `registration`) and, on outcomes, `outcome`:

- `completed`: the handler returned a valid order or completed the registration checkout.
  This includes free, transfer, point-of-sale and deferred-balance submissions.
  It does not imply that money was received.
- `pending_payment`: a provider payment was started and the order still awaits
  validation or the registration payment hasn't succeeded. A redirect URL is not
  required for this outcome.
- `rejected`: an expected refusal (for example, invalid cart, unavailable stock,
  permission denied, or a declined payment).
- `unavailable`: registration stopped before saving because the checkout waited too
  long in the queue or its connection had already closed (`too_busy`).
- `technical_failure`: the handler failed unexpectedly, including internal errors
  surfaced as server errors and failures wrapped as Buckaroo payment creation errors.

The counters are independent of trace sampling. They count submissions rather than
individual orders, registrations or payment updates. Requests rejected before the
handler and later payment callbacks do not change these counters.

### Payment progress

`stamhoofd.payment.stripe_webhook.outcomes` records one outcome per decoded Stripe
webhook handler call. Its only label is `outcome`:

- `handled`: the account was updated or the payment check returned normally with
  a local payment. A check can finish without changing the payment.
- `ignored`: the event type is unsupported or the event has no actionable reference.
- `missing_local_state`: the referenced account, intent, checkout session,
  organization or payment could not be resolved locally.
- `coalesced`: another delivery superseded this delivery during the payment debounce.
- `invalid_signature`: signature verification rejected the request.
- `technical_failure`: the handler failed, or the Stripe poll caught an error
  that it normally logs while acknowledging the delivery.

`stamhoofd.payment.confirmation.duration` records seconds from local payment
creation to the committed success observed by a provider status check. Its only
label is `provider`. It covers regular payments moving from `Created` or `Pending`
to `Succeeded`; it excludes manual updates, local expiry, refunds, and synchronous
checkout results. The measurement uses the local commit rather than the
provider's payment timestamp and adds no database queries. The per-payment queue
serializes checks in one API process, and retries that load a succeeded payment
do not add a sample. Replicas can observe the same transition concurrently, so
the histogram is not a count of unique successful payments.

### Payment and settlement backlogs

The API's `payment-backlog-metrics` cron refreshes these unlabeled gauges on the
regular cron cadence (every five minutes in production, where crons and the
application meter are enabled). Scrapes read the last successful in-memory
snapshot without querying MySQL. Before the first successful refresh the gauges
are absent; a failed refresh leaves the previous snapshot and is logged as a cron
failure. A measured empty backlog has a count and age of zero.

- `stamhoofd.payment.overdue_pending.count` and
  `stamhoofd.payment.overdue_pending.oldest_age.seconds` cover regular payments
  using an online method and still in `Created` or `Pending` beyond the local
  expiry cutoff. This is one day after creation, or three weeks for direct debit
  (one hour for either in development). Age is measured from payment creation.
- `stamhoofd.settlement.unresolved.count` and
  `stamhoofd.settlement.unresolved.oldest_age.seconds` use the same filters as
  the nightly problem report: paid platform Stripe payouts with a nonzero
  unexplained amount, paid platform payouts still unsynced with a nonzero
  unexplained amount, and paid payouts with fees still uninvoiced after 31 days
  when automatic fee invoicing is enabled. A payout in more than one category
  counts once, without the email's per-category cap. Without a platform
  membership organization the report's scope is empty. Age is measured from
  the payout's settlement date.

Each age is measured at refresh time. These are database totals: API replicas
with cron enabled can report the same backlog, so do not sum across replicas.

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

Catch errors locally when the code can act on them. For example, if cancellation is harmless, ignore that specific error and rethrow anything else unchanged. If a job must continue after an unexpected failure, report it once where the job decides to continue.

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
