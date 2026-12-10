# Statistics syncer

Keeps the platform statistics database up to date: the separate, de-identified database that Metabase
reports on. It runs the nightly sync from the main administration.

It is deliberately its own service. The sync reads the whole administration in one pass, and the cron
scheduler has no distributed lock, so running it inside the API would mean one full pass per API
instance, competing with request handling. It runs on a replica server and pushes to the statistics
database on the Metabase server, so it holds two connections: `STAMHOOFD.stamhoofdDatabase` for the
administration it reads, `STAMHOOFD.statisticsDatabase` for the schema it writes.

It owns the schema it writes into: `src/migrations/` holds the migrations of the statistics database,
`src/schema.ts` runs them and `src/database.ts` connects to it. That database keeps a migration
history of its own, in its own `migrations` table, so it can be moved to another server without
dragging the main one along.

The report read off the schema lives in `@stamhoofd/metabase`. It depends on nothing here: it is a
shared package, so the dependency could only run the wrong way.

## Running

```bash
pnpm run start        # boot the service
pnpm run migrations   # migrate the statistics database (part of `pnpm stam db migrate` from the repo root)
```

Wherever this service runs, it syncs: there is nothing to switch off in configuration, so deploy it
only for a platform that has statistics to report on. In development it runs on every cron tick.
Elsewhere it tries on startup and retries on later ticks until the first cycle succeeds. After that,
it runs between 03:00 inclusive and 06:00 exclusive UTC, at least 12 hours after the last successful
cycle in that process.

`STAMHOOFD.IMPORTED_UNTIL` marks how far back the numbers come from an external import instead of from
this administration; periods ending before it are frozen and left to that import.

A period the administration has locked stops being synced as well, one run later: the run that first
sees the lock still writes the changes and the deletions of that day, and settles the period at the
end if it came through in full. Unlocking a period brings it back into the sync, unless it ended more
than a year ago.

## Sync telemetry

The `statistics.cycle` span covers the whole sync. Its `statistics.incremental`,
`statistics.deletes`, and `statistics.settle` children show the three passes in
order. A failed pass ends the cycle before the remaining passes run.

Use the [cron completion timestamp](../../shared/crons/README.md) for `worker="syncPlatformStatistics"`
to tell when all three passes last completed in this process. To check an individual table across
process restarts, use the following gauges. Both report Unix seconds with a fixed `table` label:

| Instrument                                                     | Persisted field in `stats_sync_state`                                 |
| -------------------------------------------------------------- | --------------------------------------------------------------------- |
| `stamhoofd.statistics.incremental.last_completed.timestamp`    | `lastSucceededAt`, when the table finished its incremental pass       |
| `stamhoofd.statistics.reconciliation.last_completed.timestamp` | `lastReconciledAt`, when the table finished its delete reconciliation |

Each table's timestamp can advance even if a later table or pass fails. The timestamps measure
pass completion; the source-row watermark is a separate cursor. Each gauge reports only tables
with a persisted timestamp for that pass. When metrics are enabled, the service refreshes its
in-memory snapshot on startup and after launched cron invocations, including job-level skips.
Overlapping requests trigger a follow-up read. A failed read keeps the previous snapshot and emits
`statistics.completion_metrics.refresh_failed`.
