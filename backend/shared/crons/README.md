# Scheduled jobs

Register jobs with a fixed worker name. Each launched job runs in a new
`cron.execute` trace, independent of the context that started the scheduler.
If a job throws, its failure log can correlate with the job span. Jobs skipped
by the scheduler do not start a span.

See the [observability guide](../../../contributing/observability.md#traces-which-operation-took-time).
