# OpenTelemetry terminal renderer

`TerminalRenderer` implements the official OpenTelemetry `SpanProcessor` and
provides a scoped `log` sink. Applications own SDK initialization and shutdown.
Use it to show nested progress, duration and failure status for recording spans
with an `operation.label` attribute. Redact labels and log content before sending them.

## Render an operation

In a Node.js ES module with no SDK already registered, install the three packages
imported below. Redirect stderr to see permanent lines instead of a live spinner.

```ts
import { readdir } from 'node:fs/promises';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { log, withLogSink, withSpan } from '@stamhoofd/common-opentelemetry-decorators';
import { TerminalRenderer } from '@stamhoofd/node-opentelemetry-terminal';

const terminal = new TerminalRenderer({ groupBy: ['environment'] });
const sdk = new NodeSDK({ spanProcessors: [terminal] });
sdk.start();
try {
    const files = await withLogSink(terminal.log, () =>
        withSpan(
            'scan',
            () => {
                log('debug', 'Reading current directory');
                return readdir('.');
            },
            { label: 'Scanning files', fields: { environment: 'staging' } },
        ),
    );
    console.log(files.length);
} finally {
    await sdk.shutdown();
}
```

The count goes to stdout. The [normal-mode SDK test](src/terminal.test.ts)
checks the heading, start and completion on a redirected stream and verifies
that debug output is hidden. Elapsed time varies:

```text
staging
  Scanning files...
  ✓ Scanning files — 0.1s
```

## Missing progress and failures

If no progress appears, check that the sampler records the span and that the
label is present at span start. Add an exporter processor alongside the
renderer for remote traces. If the directory read fails, the operation shows
`✗` and the rejection still reaches your caller. Report it at the command boundary.

Normal mode shows descriptively labelled operations and info/warning/error messages.
Spans with `operation.label.kind: 'command'` are trace-only unless verbosity is
`verbose`. In verbose mode they appear nested beneath their labelled parent;
filtering presentation does not discard exported spans or their ancestry.
Info records with `operation.progress: true` update the active span's live detail
in a TTY; redirected output receives ordinary progress lines instead. The original
operation label is retained for completion output:

```ts
await withSpan(
    'files.scan',
    async () => {
        log('info', '25/100 files', { 'operation.progress': true });
        // Await the remaining work here.
    },
    { label: 'Scanning files' },
);
```

```text
⠋ Scanning files — 25/100 files — 0.4s
```

The live line is replaced on completion by `✓ Scanning files — 1.0s`
(actual durations vary), or `✗` if the span failed.
Set the span attribute `operation.summary` to append a final result to that
completion line, for example `✓ Tests: api — 42 passed — 1.0s`. Progress events
with `operation.progress.liveOnly: true` update TTY progress but do not print
intermediate lines in redirected/CI output. Neither replaces the operation label.
Verbose adds debug messages, including command/output diagnostics. Quiet shows
warnings and errors and keeps plain process output at non-debug levels.

## Output and interaction

Output defaults to stderr, or the supplied `stream`. Inject a shared `terminal`
from `@stamhoofd/node-terminal` to coordinate multiple renderers and prompts. The renderer
disposes only its own region; the application disposes the injected coordinator.
`TerminalRendererOptions` accepts either `terminal` or `stream`, not both. Color
detection uses the actual destination, including when a terminal is injected.
Non-TTY streams receive plain start/completion lines.
`groupBy` selects context attributes to display as headings.

Chalk styling uses bold group headings, cyan progress, green/red completion,
dim commands and timings, and yellow warnings. Labels marked
`operation.label.kind: 'command'` are dimmed
in live progress and start/completion lines; descriptive labels keep normal styling.
Process output is indented beneath
its labelled ancestor with a muted gutter; stderr is explicitly labelled. Split
chunks keep their original text together, and incomplete lines are terminated
before a new diagnostic or completion line. Child output itself is not recolored.
Output records with `diagnostic.output.style: 'plain'` omit gutters and indentation
while retaining coordinated writes and partial-line handling.
Color support follows the destination stream; `NO_COLOR` disables renderer colors.
Use `color: false` to disable styling or `color: true` to force basic color in an
embedded renderer. This never adds ANSI codes to log events or exported spans.

`withInteractiveOperation(label, callback)` shows a static yellow `?` and dim
command while the callback owns prompt output. Successful short interactions
collapse to a green `✓` line; failures preserve output and show `✗`. Quiet mode
still displays the prompt, but omits progress. Labels must already be redacted.

## Lifecycle

Call `shutdown()` through SDK shutdown or explicitly when finished. It stops the
animation, terminates partial output, clears tracked spans and disposes its region.
An internally created terminal is disposed too. Repeated shutdown calls are no-ops.
Cleanup is still attempted if output fails; that shutdown call rejects with the
cleanup failure. Later span notifications are ignored and `log` returns false.
An interactive callback invoked after shutdown still runs, but its writer returns
false and produces no output.

`forceFlush()` is a no-op: rendering is synchronous, and any prompt buffering is
owned by the terminal coordinator rather than the span processor.

## How it works

[TerminalRenderer](src/terminal.ts) owns live progress. The separate
[trace view](src/trace-view.ts) formats snapshots of completed spans; the caller
owns transport and retention. The [application-logs subpath](src/application-logs.ts)
exports `terminalLogs` for SDK logs on stdout and `formatApplicationLog` for
callers that write the result themselves. Both use the same short
[trace reference](src/trace-reference.ts) as the trace view for valid span contexts.

1. In the scan example, `onStart` records the parent before checking visibility.
   This lets children find the nearest visible ancestor through hidden spans.
   The environment heading adds one indentation level. A TTY gets a live region;
   redirected stderr gets the permanent start line.
2. `log` filters the debug message at normal verbosity. Live progress can change
   the active row's detail, but `onEnd` uses the saved label and SDK duration
   for both success and failure. It removes the span from both maps. `shutdown`
   clears any remaining entries and stops the renderer's timer.
3. For completed traces, `createTraceView` calls `formatTree` on each snapshot.
   In default compact mode a healthy child without its parent can yield no text
   until the final snapshot. A missing remote parent can instead mark a local
   root. See [the snapshot and log correlation tests](src/trace-view.test.ts).

To change command visibility, start with `onStart` and the verbosity cases in
[terminal.test.ts](src/terminal.test.ts). Run `stam test opentelemetry-terminal`
from the repository root.
