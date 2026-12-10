# Scheduled obligations

Register fixed, operator-relevant jobs with `registerCron(name, method, { trackObligation: true })`.
Return a bounded skip reason if a gate prevents work, `incomplete` if a pass spans multiple ticks
and has not reached its end, or return normally with no value when the pass completed. A completed
pass can find no work or handle item-level failures and continue. Use the owning worker outcomes,
item-level error events, and backlog to assess those results.

| Instrument | Labels | Meaning |
| --- | --- | --- |
| `stamhoofd.cron.last_completed.timestamp` | `worker` | Unix seconds when the latest pass completed in this process. Absent until the first completion; skips, partial passes and thrown failures leave it unchanged. |
| `stamhoofd.cron.running.age` | `worker` | Monotonic seconds since the current job started, or zero while idle. |
| `stamhoofd.cron.skipped` | `worker`, `reason` | Count of dispatch or job gates. Dispatch reasons: `disabled`, `read_only`, `waiting_for_seeds`, `shutdown`, `already_running`. Job gates include `not_configured`, `startup_grace`, `outside_window`, `already_completed`, and `not_due`. |

Use the job cadence and the instances expected to run it when interpreting missing or stale
completion. This process-local timestamp is separate from durable sync state and external backup
health checks. The aggregate `cron_dispatch` worker retains its existing `returned`, `error` and
`skipped` outcomes.

The scheduler reports an unexpected error where it consumes it. A job that catches an unexpected
item failure and continues must report it at that catch instead. Use a fixed boundary name and send
the original error through `reportException`, which filters expected domain errors and uses the
application's exception privacy and deduplication rules.
