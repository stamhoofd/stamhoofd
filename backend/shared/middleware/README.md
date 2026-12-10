# Backend middleware

API and renderer pass their request tracing wrapper to `registerHttpRequestLogs`. Tracing and access logs share the router’s route-match callback. The native OpenTelemetry server span starts before parsing and ends on response finish or premature close, and is active for child operations such as the API's health checks. The span has a bounded method and a status if headers were sent. For matched requests, it records the endpoint's class name as `stamhoofd.endpoint.name`. This attribute is omitted on unmatched requests. An abort or HTTP 5xx marks the span as failed. Incoming trace headers are ignored.

An application that must authenticate a remote parent can opt into deferral for a specific method and normalized path with `traceHttpRequest(req, res, handle, { defer })`. After authentication, run the rest of the operation in `continueHttpRequest(parent, handle)`, where `parent` is the verified OpenTelemetry `SpanContext` or `undefined` for a root. If the request finishes before continuation, the adapter records one root span. Both paths use the original arrival time.

Call `registerHttpRequestLogs(routerServer)` for access logs alone, or `registerHttpRequestLogs(routerServer, traceHttpRequest)` for both signals. The middleware emits `http.request.started` on arrival and `http.response` on finish or premature close. OPTIONS requests are skipped. The two records share a process-local `http.request.id`, even with tracing disabled. A start without a completion identifies an unfinished request.

The completion contains the bounded HTTP method, matched endpoint class if known, elapsed milliseconds, and status if headers were sent. A premature close adds `aborted: true`. Statuses of 500 or higher are ERROR; other responses are INFO. PM2 shows both. Only ERROR responses pass the production runner’s remote WARN threshold. For an unexpected dispatch failure, a separate local `http.request.failed` record carries bounded error details and the same ID. Request URLs, headers, bodies and exception messages are excluded.

When a server span is available, its context correlates the response record even if the span was deferred or unsampled. Log emission is independent of the trace sampling decision.

See the [middleware lifecycle diagram](../../../packages/node/endpoints/docs/endpoints.md#middleware-lifecycle) for when the HTTP hook runs and how it differs from response middleware.

Run `pnpm stam test backend-middleware` to check the HTTP response boundary.
