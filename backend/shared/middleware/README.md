# Backend middleware

API and renderer pass the tracing middleware `traceHttpRequests()` to `registerHttpRequestLogs`. The native OpenTelemetry server span starts at arrival and ends on response finish or premature close. It is active from dispatch until the reply is written, including error handling, for child operations such as the API's health checks. The span has a bounded method and a status if headers were sent. For matched requests, it records the endpoint's class name as `stamhoofd.endpoint.name`. This attribute is omitted on unmatched requests. An abort or HTTP 5xx marks the span as failed. Incoming trace headers are ignored. A request that cannot be parsed still gets a span, but nothing runs inside it.

An application that must authenticate a remote parent can opt into deferral for a specific method and normalized path with `traceHttpRequests({ defer })`. After authentication, run the rest of the operation in `continueHttpRequest(parent, handle)`, where `parent` is the verified OpenTelemetry `SpanContext` or `undefined` for a root. If the request finishes before continuation, the middleware records one root span. Both paths use the original arrival time.

Call `registerHttpRequestLogs(routerServer)` for access logs alone, or `registerHttpRequestLogs(routerServer, traceHttpRequests())` for both signals. The middleware emits `http.request.started` once the route is chosen, so it names the endpoint, and `http.response` on finish or premature close. A request that ends before a route is chosen logs both at the end. OPTIONS requests are skipped. Both records carry a process-local `http.request.id`. A start without a completion identifies an unfinished request.

Every log record emitted while the request is handled gets the same `http.request.id` and the client address (`client.address`), even with tracing disabled. `LogMiddleware` sets them in `wrapRun`, so this covers dispatch, error handling and writing the reply, but not a failure to parse the incoming request. The endpoint class (`stamhoofd.endpoint.name`) is added from the moment the route is chosen, and the authenticated user (`user.id`, set by the API) from the moment of authentication. So INFO, WARN and ERROR records of a request can all be filtered by client, endpoint and user. Use [`setRequestLogAttribute`](../../../packages/node/application/src/request-log.ts) to add another attribute.

The completion contains the bounded HTTP method, elapsed milliseconds, and status if headers were sent. Filter by `stamhoofd.endpoint.name` to find completions for a particular endpoint class, including when its query or body decoder fails. If no route was selected, the attribute is omitted and `url.path` holds the requested path instead. A premature close adds `aborted: true`. Statuses of 500 or higher are ERROR; other responses are INFO. PM2 shows both, and both are exported remotely. For an unexpected dispatch failure, a separate local `http.request.failed` record carries bounded error details and the same ID. Queries, headers, bodies and exception messages are excluded from these records; the path is only included for a request that matched no endpoint.

When a request fails, the middleware writes the path, the error, the query and the body to stderr, each line prefixed with `http.request.id=<id>`. Values of keys that contain `password`, `secret`, `token`, `key` or `signature`, or are named `code`, are masked, also in a body that could not be parsed. A body is cut off after 100 000 characters. Multipart uploads and bodies over 1 MB or without a `Content-Length` are not read. These lines stay on the server and are never exported. Expired access tokens, unknown domains and webshops, and too large attachments are skipped.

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
