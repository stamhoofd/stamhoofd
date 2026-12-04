# In-process queues

`QueueHandler.schedule` starts `queue.wait` from submission to dequeue and
`queue.execute` while the handler runs. The spans share the submitter's active
parent when there is one; otherwise each starts a new trace. Both are subject
to sampling.
Pending cancellations record a failed wait without execution. Cooperative
aborts end the execution with a fixed cancellation category. Failure logs
correlate with the item's execution span, or its wait span if canceled before
execution. Queue keys and exception details stay out of spans.

See the [observability guide](../../../contributing/observability.md#traces-which-operation-took-time).
