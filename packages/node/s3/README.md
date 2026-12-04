# S3 PUT tracing

Use `putObject(client, command)` for single-object S3 PUTs. `storage.put`
covers the SDK send and any SDK retries. It uses the active parent span when
available and starts a new trace otherwise. The wrapper returns the SDK
response or throws the original error.

Spans can include a capped retry count, a validated HTTP status and a fixed
failure category. Buckets, keys, objects and exception details stay out of spans.
See the [observability guide](../../../contributing/observability.md#traces-which-operation-took-time).
