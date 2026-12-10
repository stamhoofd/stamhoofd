# Backend middleware

API and renderer opt into a native OpenTelemetry server span with `routerServer.wrapHttpRequest = traceHttpRequest`. It starts before parsing and ends on response finish or premature close, and is active for child operations such as the API's health checks. The span has a bounded method and a status if headers were sent. For matched requests, it records the endpoint's class name as `stamhoofd.endpoint.name`. This attribute is omitted on unmatched requests. An abort or HTTP 5xx marks the span as failed. Incoming trace headers are ignored.

An application that must authenticate a remote parent can opt into deferral for a specific method and normalized path with `traceHttpRequest(req, res, handle, { defer })`. After authentication, run the rest of the operation in `continueHttpRequest(parent, handle)`, where `parent` is the verified OpenTelemetry `SpanContext` or `undefined` for a root. If the request finishes before continuation, the adapter records one root span. Both paths use the original arrival time.

Register `LogMiddleware` with `routerServer.addRequestMiddleware(LogMiddleware)` to emit one native OpenTelemetry `http.response` record on finish or premature close. OPTIONS requests are skipped. Without this middleware, the router emits no response record.

The record contains the bounded HTTP method, elapsed milliseconds, and status if headers were sent. A premature close adds `aborted: true`. Statuses of 500 or higher are ERROR and include `stamhoofd.endpoint.name` if the router matched an endpoint before completion, even if decoding or writing the reply failed. Other responses are INFO. The development runner renders both, while only ERROR responses pass the production runner’s WARN threshold. Neither the request URL, headers, body nor exception text are included.

When a server span is available, its context correlates the response record even if the span was deferred or unsampled. Log emission is independent of the trace sampling decision.

API, renderer, backup and redirecter pass `httpOperationFamily` to `observeHttpServer`. It adds
`operation_family` to `stamhoofd_http_request_duration_milliseconds` at response completion,
independently of trace sampling. The fixed values are `health`, `preflight`, `authentication`,
`webshop_checkout`, `registration_checkout`, `payment`, `render`, `backup`, `redirect`,
`other` (matched but not assigned a family), and `unmatched` (no route was selected).
The existing `status_class="aborted"` sample uses the family known at disconnect.
The family comes from the router match, so a matched endpoint that returns 404 keeps its
family. The in-flight gauge stays service-wide.

See the [middleware lifecycle diagram](../../../packages/node/endpoints/docs/endpoints.md#middleware-lifecycle) for when the HTTP hook runs and how it differs from response middleware.

Run `pnpm stam test backend-middleware` to check the HTTP response boundary.
