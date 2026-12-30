# Simple errors

`@stamhoofd/common-errors` contains the error classes shared by the browser and backend.

```ts
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
```

Run `pnpm stam test errors` for tests and `pnpm stam check typecheck @stamhoofd/common-errors`
for production and test typechecking. Shared builds produce JavaScript in `dist`
and declarations in `dist-types`.

Errors accepts the structural `ErrorData` decoding contract without depending on
the encoding package. Encoding owns cross-package round-trip tests. All consumers
use the same workspace error implementation.

Use `errorDiagnostics(error)` when logging a caught exception locally. It extracts
a recognized exception type and code, numeric HTTP status and up to eight
application source locations. It omits messages, causes and provider responses.
Keep these diagnostics out of remote log records.

Use `void reportException({ error, boundary: 'backend.request', logger })` for a terminal
failure, or await it before process exit. The fixed boundary groups exceptions and
appears as `exception.boundary` on the log. Severity defaults to ERROR. Set
`severityNumber` to `SeverityNumber.FATAL` if the failure stops the application.
Use the calling package's logger and `logger.emit()` for warnings. Pass `eventName`, `body`
and `attributes` to customise the log without changing the exception payload.
The default event is `exception.reported`. The log includes a safe `exception.type`,
the same `exception.message` as the exception report and the SDK's `exception.event_id`
when available. Logging works without an SDK.
The Node runner owns startup and fatal lifecycle logs.

Explicit captures skip non-errors and `SimpleError(s)` before invoking the SDK.
Vue and window integrations apply the same rule to automatic captures. Explicit
`browser.*` reports also skip aborts, dynamic import failures and `SyntaxError`
messages that can quote response data. Each client
reports an accepted error object once. Fatal Node boundaries wait briefly for a
flush; ordinary request handlers do not flush the client.

`ExceptionDelivery.prepareExceptionEvent` selects the deployment tags, `error.name`
(falling back to `Error`), `error.message` and up to 20 matching application frames.
Raw MySQL driver errors carry only an allowlisted code or a generic database failure message.
SMTP delivery, prerender and PDF rendering use fixed messages to omit addresses and URLs.
Prerender and PDF messages end with the error code, Chromium network error or error type, such as
`Prerender failed: net::ERR_NAME_NOT_RESOLVED`.
Other messages are sent as written, so keep credentials and secrets out of them.
Use stable error names: names are sent and used for
grouping, so keep instance-specific details out of them. Frames contain only debug
IDs and generated coordinates. The Node reporter also supplies the active trace
and span IDs for correlation, the latest logs of the request as breadcrumbs and
[optional API pseudonyms](../../node/application/README.md#backend-exception-reporting).
Window errors need an owned frame. The transport
sends only the selected event, excluding attachments and SDK-internal failures.

Run `stam test vite-config exceptionOrigin exceptionArtifacts` for browser transport
and source mapping, and `stam test api exception-privacy exception-delivery` for Node.
With all five service builds available, set `STAM_BACKEND_EXCEPTION_SMOKE=1` to include
the compiled startup checks. See the [DevOps staging runbook](https://github.com/stamhoofd/devops/blob/main/README.md#better-stack-errors-deploy-and-verify-on-staging)
for deployment and live verification.
