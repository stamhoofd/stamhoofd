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
- **DevOps / PM2** executes the [production executable](../application-production/bin/run.js) from the deployed workspace, with the service's Node heap flags and working directory. It exports WARN and higher log records to `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`. Set `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` or `OTEL_EXPORTER_OTLP_ENDPOINT` to enable traces. Producers own the fields they emit; the collector owns forwarding to Better Stack.

To migrate another backend, default-export its `Application` and ensure its build produces `dist/src/application.js`. There are no per-service launcher files, manifests, or runner-selection flags. Both commands expect this path; they do not fall back to `dist/index.js`.

The runtime emits `application.ready` and `application.stopped` at INFO and `application.startup.failed` at ERROR. The runner executable also records `application.unhandled` before terminating on an unhandled rejection. Fatal paths flush the provider before exit. The runner prints bounded error diagnostics to stderr; those fields are not attached to lifecycle records.

The executable also reports unexpected startup failures and unhandled rejections
to the optional exception sink. Fatal exit waits at most 1.5 seconds for that
submission, independently of the telemetry flush.
