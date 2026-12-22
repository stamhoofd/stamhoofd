# Backend middleware

API and renderer pass their request tracing wrapper to `registerHttpRequestLogs`. Tracing receives the endpoint name at route selection; access logs and metrics read the same match at response completion. The native OpenTelemetry server span starts before parsing and ends on response finish or premature close, and is active for child operations such as the API's health checks. The span has a bounded method and a status if headers were sent. For matched requests, it records the endpoint's class name as `stamhoofd.endpoint.name` and is named after both, for example `POST CreateTokenEndpoint`. An unmatched request is named after its method only and omits this attribute. An abort or HTTP 5xx marks the span as failed. Incoming trace headers are ignored.

An application that must authenticate a remote parent can opt into deferral for a specific method and normalized path with `traceHttpRequest(req, res, handle, { defer })`. After authentication, run the rest of the operation in `continueHttpRequest(parent, handle)`, where `parent` is the verified OpenTelemetry `SpanContext` or `undefined` for a root. If the request finishes before continuation, the adapter records one root span. Both paths use the original arrival time.

Call `registerHttpRequestLogs(routerServer)` for access logs alone, or `registerHttpRequestLogs(routerServer, traceHttpRequest)` for both signals. The middleware emits `http.request.started` on arrival and `http.response` on finish or premature close. OPTIONS requests are skipped. The two records share a process-local `http.request.id`, even with tracing disabled. A start without a completion identifies an unfinished request.

The completion has a readable message, such as `POST CreateTokenEndpoint → 500 (7 ms)`, and contains the bounded HTTP method, elapsed milliseconds, and status if headers were sent. Filter by `stamhoofd.endpoint.name` to find completions for a particular endpoint class, including when its query or body decoder fails. If no route was selected, the attribute is omitted. A premature close adds `aborted: true`. Statuses of 500 or higher are ERROR; other responses are INFO. PM2 shows both. Only ERROR responses pass the production runner’s remote WARN threshold. For an unexpected dispatch failure, a separate local `http.request.failed` record carries bounded error details and the same ID. Request URLs, headers, bodies and exception messages are excluded from these records. The exception message is in the `exception.reported` record of the same trace.

When a server span is available, its context correlates the response record even if the span was deferred or unsampled. Log emission is independent of the trace sampling decision.

API, renderer, backup and redirecter pass `matchedEndpointName` to `observeHttpServer`.
The `endpoint` label on `stamhoofd_http_request_duration_milliseconds` uses the same class
name as `stamhoofd.endpoint.name` in logs and traces, independently of trace sampling.
For example, a missing order can produce `endpoint="GetOrderEndpoint",status_class="4xx"`.
`endpoint="unmatched"` means no route had been selected when the response finished or
the client disconnected. The in-flight gauge stays service-wide.

Each observed combination of endpoint, method and status class creates a histogram.
Routes with the same class name share a label. Renaming a class starts a new series.

See the [middleware lifecycle diagram](../../../packages/node/endpoints/docs/endpoints.md#middleware-lifecycle) for when the HTTP hook runs and how it differs from response middleware.

Run `pnpm stam test backend-middleware` to check the HTTP response boundary.
