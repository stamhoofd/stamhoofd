# Scheduled obligations

Register fixed, operator-relevant jobs with `registerCron(name, method, { trackObligation: true })`.
Use a fixed job name for the `worker` label. Return a bounded skip reason if a gate prevents work,
`incomplete` if a pass spans multiple ticks and has not reached its end, or no value when the pass
completed. A completed pass can find no work or handle item-level failures and continue. Use the
owning worker outcomes, item-level error events, and backlog to assess those results.

These instruments cover only jobs registered with `trackObligation`:

| Instrument                                | Labels             | Meaning                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stamhoofd.cron.last_completed.timestamp` | `worker`           | Unix seconds when the latest pass completed in this process. Absent until the first completion; skips, partial passes and thrown failures leave it unchanged.                                                                                                                       |
| `stamhoofd.cron.running.age`              | `worker`           | Monotonic seconds since the current job started, or zero while idle.                                                                                                                                                                                                                |
| `stamhoofd.cron.skipped`                  | `worker`, `reason` | Count of gated invocations, once per affected job. Scheduler reasons: `disabled`, `read_only`, `waiting_for_seeds`, `shutdown`, `already_running`. Job reasons: `disabled`, `not_configured`, `startup_grace`, `outside_window`, `already_completed`, `already_running`, `not_due`. |

Use the job cadence and the instances expected to run it when interpreting missing or stale
completion. The timestamp resets on process restart; use durable sync state and external backup
health checks for history and service health. The aggregate `cron_dispatch` worker counts every
resolved invocation as `returned`, including job gates and partial passes. A scheduler gate counts
as `skipped`; a thrown job failure counts as `error`.

Each launched job starts a root `cron.execute` span. Scheduler gates do not start a job span.
Every log record emitted while the job runs gets the job name as `worker`, also from shared services.
See the [observability guide](../../../contributing/observability.md#traces-which-operation-took-time).

The scheduler reports an unexpected error where it consumes it. A job that catches an unexpected
item failure and continues must report it at that catch instead. Use a fixed boundary name and send
the original error through `reportException`, which filters expected domain errors and uses the
application's exception privacy and deduplication rules.
