# OpenTelemetry decorators

Use `@stamhoofd/common-opentelemetry-decorators` to measure a method, function, or block of work. The application configures the OpenTelemetry SDK and context manager; importing the package does not start an exporter or write logs.

## Choose a span boundary

| API                                  | Use when                                                      |
| ------------------------------------ | ------------------------------------------------------------- |
| `@instrument(name, options?)`        | Each call to a method should create a span.                   |
| `instrument(name, fn, options?)`     | You want a reusable function that starts a span on each call. |
| `withSpan(name, callback, options?)` | You want to run a block immediately inside a span.            |

Pass your module’s `tracer` to keep the service’s instrumentation scope. Use a stable operation name and select fields explicitly; arguments, results, and exception messages are never captured automatically.

```ts
import { trace } from '@opentelemetry/api';
import { instrument, withSpan } from '@stamhoofd/common-opentelemetry-decorators';

const tracer = trace.getTracer('@stamhoofd/backend');

class InvoiceService {
    @instrument('invoice.generate', { tracer })
    async generate(invoice: Invoice) {
        // Only the save is timed as invoice.persist; generation is its parent span.
        await withSpan('invoice.persist', () => invoice.save(), { tracer });
    }
}
```

The method decorator uses TypeScript’s `experimentalDecorators`. Both forms of `instrument` accept a `fields` function that selects attributes from the argument tuple; decorator selectors may need an explicit tuple type. `withSpan` accepts a plain `fields` object.

For a standalone function, wrap it once and call the returned function. This example records the batch size without recording the rows:

```ts
const saveBatch = instrument('import.save_batch', saveRows, {
    tracer,
    fields: ([rows]) => ({ 'batch.size': rows.length }),
});
await saveBatch(rows);
```

## When a span ends

All three forms preserve synchronous results and end the span when the function returns or its native Promise settles. A throw or rejection marks the span `ERROR` and propagates the original error. Use `markSpanFailed()` when a result indicates failure without throwing; it marks the active span without ending it.

```ts
import { markSpanFailed, withSpan } from '@stamhoofd/common-opentelemetry-decorators';

const exitCode = await withSpan('build.check', async () => {
    const code = await runChecks();
    if (code !== 0) markSpanFailed();
    return code;
});
```

Await all work that belongs to the operation. Returning a stream, generator, or non-native thenable does not keep the span open while it is consumed. For those lifetimes, end the span explicitly at the completion event.

## Context and CLI output

Nested operations inherit `fields` through OpenTelemetry context and can override them locally. This requires a working async context manager; the CLI uses the Node SDK, and browser context propagation across `await` is not guaranteed. A `label` applies only to its own span: the CLI uses `operation.label` for progress lines, while unlabelled spans remain available for tracing.

`withLogSink(sink, callback)` directs output to a synchronous sink for the duration of the callback’s context. `log()` merges inherited fields, then message fields, then valid active trace and span IDs. It returns `true` only if the sink acknowledges the entire message; absent, filtering, or throwing sinks leave it unacknowledged. Use `hasLogSink()` if an adapter needs a fallback. The caller owns buffering, flushing, and disposal.

Use `diagnostic()` for command, output, and failure messages. Commands and ordinary output use debug severity, output with `always: true` uses info, and failures use error. A failure diagnostic does not mark the span failed. Diagnostics go to the sink rather than becoming span events; passing a sink directly bypasses `log()`’s field and trace-ID enrichment.

```ts
import {
    diagnostic,
    hasLogSink,
    log,
    withLogSink,
} from '@stamhoofd/common-opentelemetry-decorators';

function showBuildCommand() {
    if (hasLogSink()) {
        diagnostic({ kind: 'command', message: 'pnpm build' });
    } else {
        process.stderr.write('pnpm build\n');
    }
}

withLogSink(
    (level, message) => {
        process.stderr.write(`[${level}] ${message}\n`);
        return true;
    },
    () => {
        showBuildCommand();
        log('info', 'Starting build', { target: 'api' });
    },
);
```

See the [API TSDoc](src/instrument.ts) for signatures and examples. Run `pnpm stam test opentelemetry-decorators` to verify the package.
