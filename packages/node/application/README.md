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

The runtime emits `application.ready` and `application.stopped` at INFO and
`application.startup.failed` at ERROR. For an uncaught throw or unhandled rejection,
the executable records `application.unhandled` at FATAL with the Node `origin`
(`uncaughtException` or `unhandledRejection`). It writes bounded diagnostics to
stderr without attaching the thrown value to the log record. The fatal handlers
exit with status 1 after a bounded flush.

Unexpected errors also go to the optional exception sink with the boundary
`backend.startup`, `backend.uncaught` or `backend.rejection`. Fatal exit waits at
most 1.5 seconds for that submission, independently of the telemetry flush.

The runner does not install signal handlers. Applications that handle SIGINT or
SIGTERM still own graceful cleanup and its exit status. Use the supervisor's exit
status, signal and restart history to diagnose external termination. An unhandled
signal or SIGKILL may end the process without any final application telemetry; for
suspected OOM kills, confirm the cause in host or container events.

## Production OTLP configuration

Both signals use HTTP/protobuf and are enabled independently:

| Variable                             | Behavior                                                                                                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | Explicit collector trace URL, including the path (e.g. `http://127.0.0.1:4318/v1/traces`).                                                                                         |
| `OTEL_EXPORTER_OTLP_ENDPOINT`        | Collector base URL used for traces if the trace-specific URL is unset. The exporter appends `/v1/traces`.                                                                          |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`   | Explicit collector log URL (e.g. `http://127.0.0.1:4318/v1/logs`). Sends WARN and higher, including records emitted inside unsampled spans.                                        |
| `OTEL_TRACES_SAMPLER`                | Defaults to `parentbased_traceidratio`. `parentbased_always_on` and `parentbased_always_off` override the decision for roots only. Child spans follow their parent's sampled flag. |
| `OTEL_TRACES_SAMPLER_ARG`            | Root ratio between `0` and `1`, inclusive. Unset, blank or invalid values use `0.1` (10%).                                                                                         |

Export requests have a 1.5-second timeout per signal; application shutdown waits up to
two seconds for both exporters to flush. For production, set the endpoints to the
collector. The collector owns onward routing and vendor credentials.

Set `STAM_METRICS_PORT` in the production runner to expose `/metrics` on
loopback. Its application-owned meter records pool checkout and driver
duration independently of trace export or sampling.

## Backend exception reporting

Set `STAM_ERRORS_ENABLED=1` and provide `STAM_ERRORS_DSN`, `STAM_ERRORS_BRAND`,
`STAM_ERRORS_RELEASE`, and `STAM_ERRORS_ENVIRONMENT` at runtime. The release must
match the build whose private source maps were uploaded. If reporting is enabled
and a required setting is missing or blank, the runner writes a diagnostic to
stderr and continues startup without exception delivery.

Use the same release identifier in `STAM_ERRORS_RELEASE` and OTLP
`service.version`, and match `STAM_ERRORS_ENVIRONMENT` to OTLP
`deployment.environment.name`. Correlate exception reports, logs and supervisor
events by deployment, service and time. Exception fingerprints include the release,
so the same defect can open separate groups after a deploy. To compare them, filter
by service, boundary and error type across both releases, then compare the original
source locations resolved with each build's private maps.

See [Verify application telemetry delivery on staging](https://github.com/stamhoofd/devops/blob/main/verify-application-telemetry.md).
