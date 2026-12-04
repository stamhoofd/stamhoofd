# Backend middleware

Register `LogMiddleware` with `routerServer.addRequestMiddleware(LogMiddleware)` to emit one native OpenTelemetry `http.response` record on finish or premature close. OPTIONS requests are skipped. Without this middleware, the router emits no response record.

The record contains the bounded HTTP method, elapsed milliseconds, and status if headers were sent. A premature close adds `aborted: true`. Statuses of 500 or higher are ERROR; other responses are INFO. The development runner renders both, while only ERROR responses pass the production runner’s WARN threshold. Neither the request URL, headers, body nor exception text are included.

See the [middleware lifecycle diagram](../../../packages/node/endpoints/docs/endpoints.md#middleware-lifecycle) for when the HTTP hook runs and how it differs from response middleware.

Run `pnpm stam test backend-middleware` to check the HTTP response boundary.
