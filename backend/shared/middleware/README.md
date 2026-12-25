# Backend middleware

API and renderer trace requests by registering `TraceMiddleware` in their `boot.ts`, after `LogMiddleware`. The order matters: the last registered `wrapRun` is the outermost, and the span has to be active before `LogMiddleware` sets the request attributes, so they are copied to it. The native OpenTelemetry server span starts at arrival and ends on response finish or premature close. It is active from dispatch until the reply is written, including error handling, for child operations such as the API's health checks. The span has a bounded method and a status if headers were sent. For matched requests, it records the endpoint's class name as `stamhoofd.endpoint.name` and is named after both, for example `POST CreateTokenEndpoint`. A request for which no endpoint was selected (an unknown URL, or refused before routing) is named after its method only. It has the requested path without its query as `url.path` instead, except for OPTIONS requests. An abort or HTTP 5xx marks the span as failed. Incoming trace headers are ignored. A request that cannot be parsed still gets a span, but nothing runs inside it.

Register `LogMiddleware` as request and response middleware for request logging; it does not need tracing. A successful request is not logged: its method, status, duration and endpoint are on its span. OPTIONS requests are skipped.

Every log record emitted while the request is handled gets the same `http.request.id` and the client address (`client.address`), even with tracing disabled. `LogMiddleware` sets them in `wrapRun`, so this covers dispatch, error handling and writing the reply, but not a failure to parse the incoming request. The endpoint class (`stamhoofd.endpoint.name`) is added from the moment the route is chosen, the organization of the request (`organization.id`, set by the API) once it is known, and the authenticated user (`user.id`, set by the API) from the moment of authentication. So INFO, WARN and ERROR records of a request can all be filtered by client, endpoint, organization and user. With tracing on, the same attributes are set on the request's span, so traces can be filtered by them too. Use [`setRequestAttribute`](../../../packages/node/application/src/request-attributes.ts) to add another attribute.

A request that ends with a status of 400 or higher is logged once as `http.request.failed`, when the response is finished. A status of 500 or higher is ERROR, a refusal (4xx) is WARN, and a routine refusal (an expired access token, an unknown domain or webshop, too large attachments) is INFO. The message of the record is the error code, such as `invalid_grant`, or the message of a `SimpleError` without a code. Without a known code there is no message, and the production exporter shows the event name instead. The bounded HTTP method, elapsed milliseconds and status are attributes. Filter by `stamhoofd.endpoint.name` to find the failures of an endpoint class, including when its query or body decoder fails. If no route was selected, `url.path` holds the requested path instead. For an expected error (`SimpleError`) the record has its `code` and `field`. For an unexpected error it has the error type and source location. Other error messages are not in this record, because they can hold user data; they are in the stderr output and, for unexpected errors, in the exception report and its `exception.reported` record. Queries, headers and bodies are never in this record. A request that the client aborted is not logged; its span is marked as failed.

When a request fails, the middleware writes the path, the error, the query and the body to stderr, each line prefixed with `http.request.id=<id>`. Every string value in the query and body is masked, whatever its key, so only keys, numbers, booleans and nulls are written. A body that could not be parsed is written as its length only. A multipart upload is skipped, and a body over 100 kB is not read: the output then says `<body too long>`. These lines stay on the server and are never exported. Expired access tokens, unknown domains and webshops, and too large attachments are skipped.

When a server span is available, its context correlates the response record even if the span was unsampled. Log emission is independent of the trace sampling decision.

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
