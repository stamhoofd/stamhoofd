# In-process queues

Choose a fixed `queue` name at the call site and put dynamic values in `id`.
Jobs are grouped by the exact `(queue, id)` pair. Omitting `id`
selects the unscoped queue and is distinct from passing an empty string.

```typescript
await QueueHandler.schedule({
    queue: 'webshop-stock',
    id: webshopId,
    handler: async ({ abort }) => {
        abort.throwIfAborted();
        await updateStock();
    },
});
```

`schedule` runs jobs one at a time by default. An explicit `parallel` limit
applies when the queue is first created and stays in effect until it drains.
Scheduling the exact key already held by the current async context runs the
handler immediately to avoid a deadlock. `currentQueues()` returns those
active keys in acquisition order.

`getSize`, `isRunning`, `cancel` and `abort` take the same `{ queue, id }` key.
`cancel` rejects waiting jobs; `abort` also signals running jobs. For
debouncing, call `debounce({ queue, id, handler, timeout })` with the delay
in milliseconds.

## Tracing

`QueueHandler.schedule` starts `queue.wait` from submission to dequeue and
`queue.execute` while the handler runs. The spans share the submitter's active
parent when there is one; otherwise each starts a new trace. Both are subject
to sampling.
Pending cancellations record a failed wait without execution. Cooperative
aborts end the execution with a fixed cancellation category. Failure logs
correlate with the item's execution span, or its wait span if canceled before
execution. Queue keys and exception details stay out of spans.

## How long did work wait?

`stamhoofd.queue.pending` and `stamhoofd.queue.oldest_pending.milliseconds`
show how many items are waiting now and how long the oldest has waited.
Use `stamhoofd.queue.wait.duration.milliseconds` to see waits that ended
between scrapes, even when no trace was sampled.

The histogram records one wait per item. The `worker` label identifies the
queue family, never the individual queue key:

- `in_process`: from submission until dispatch (`dequeued`) or cancellation
  before dispatch (`canceled`). Aborting an already running handler does not
  change its recorded wait.
- `throttled_batch`: from admission until the item's batch starts (`dequeued`).
  Items added inside a transaction enter the queue only after commit. Adding
  an item that's already pending doesn't restart its timer or add a sample.

## Which queue is slow?

For `worker="in_process"`, group by `queue` to compare operations. For example,
`queue="payments"` includes all payment IDs. Two different IDs can run in
parallel and still contribute to the same running count. The wait and execution
spans and failure logs use the same name. IDs never become telemetry labels.

A queue first appears when it is used. The first 128 names are reported
verbatim, so keep user input and identifiers in `id`. Additional names share
the `other` label but still run in independent queues.

To combine queues, sum pending and
running counts, take the maximum oldest wait, and combine histogram buckets
before calculating a percentile. A long wait with short execution times can
indicate contention even when the queue has already drained.

See the [observability guide](../../../contributing/observability.md#traces-which-operation-took-time).
