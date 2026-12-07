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
quiet. The opt-in development timing reports (`LOG_REQUEST_QUERIES` and `LOG_TIMERS`)
write locally; they list timing measurements without SQL or bindings.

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

```ts
import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('@stamhoofd/node-sql');

await tracer.startActiveSpan('mysql.execute', async (span) => {
    try {
        return await executeQuery();
    } finally {
        span.end();
    }
});
```

A slow-query warning emitted inside an active span can carry its trace and span IDs, so someone investigating the warning can find the surrounding request. Emit the warning and record metrics even when the trace isn’t sampled.

## Metrics: how often does it happen?

A counter aggregates occurrences across operations. Create it once, then increment it each time the work succeeds:

```ts
import { metrics } from '@opentelemetry/api';

const meter = metrics.getMeter('@stamhoofd/node-sql');
const completedQueries = meter.createCounter('stamhoofd.sql.queries.completed');

// After a query completes successfully:
completedQueries.add(1);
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

Report unexpected exceptions once, at the application boundary that handles them. For example:

- **Invalid invoice ID:** return the normal validation error. No exception report is needed.
- **Unexpected `TypeError` while building an invoice:** let it reach the request error handler, which reports it once. The invoice service does not need to report it before rethrowing.

Keep request payloads and user data out of reports. See the
[exception report contract](../packages/common/errors/README.md).

## Node diagnostics channels: who needs to react?

Use a [Node diagnostics channel](https://nodejs.org/api/diagnostics_channel.html) when another component in the same process needs to act on a notification. For example, the lifecycle integration publishes an event when the API is ready:

```ts
import { channel } from 'node:diagnostics_channel';

const lifecycle = channel('stamhoofd.application.lifecycle');
lifecycle.publish({ service: 'api', event: 'ready' });
```

In a Stamhoofd service, call [`lifecycle.ready(server)`](../packages/node/observability/README.md) to wait for the server to listen and publish readiness. A log reports readiness to an operator; the [`stam dev` listener](../packages/node/dev-tools/src/application.ts) forwards the notification to the supervisor even when telemetry is disabled.
