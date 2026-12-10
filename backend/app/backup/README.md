# Stamhoofd Backup service

The backup service stores encrypted MySQL dumps and binary logs (binlogs) in object storage such as S3.
A dump provides a starting point for recovery. Replaying binlogs applies changes made after the dump.

## Upload health and recovery

An authenticated [`GET /health`](src/endpoints/HealthEndpoint.ts) returns `503` if any of
these checks fail:

- The latest known full backup is at most 25 hours old and meets `MINIMUM_BACKUP_SIZE`
  (default: 1,000,000 bytes).
- A binlog backup pass completed in the last 10 minutes.
- On a replica, the replication check passes.

The `backup_full`, `backup_binlogs`, and `backup_clean` [worker metrics](src/crons.ts)
describe job activity. A successful binlog pass covers only files MySQL currently lists
and can reuse existing uploads. For example, if an older binlog is missing from storage
and MySQL has already purged it, the health check can pass even though replay would stop
at the gap.

Follow [Verifying recovery](https://github.com/stamhoofd/devops/blob/main/README.md#verifying-recovery)
to restore a dump in isolation and replay its binlogs. Record the latest point you could
recover, where replay stopped and why, and how long the restore took.

## Scheduled passes

The [shared cron metrics](../../shared/crons/README.md) track these passes in each backup process:

| `worker`        | What a completed pass means                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createBackups` | The scheduled full dump uploaded successfully. The job is due daily from 02:00 through the 05:00 minute in Brussels time. If the backup queue is already busy, the job skips without advancing the cron timestamp. |
| `backupBinLogs` | The pass finished checking and uploading the available binlogs, possibly reusing existing uploads.                                                                                                                 |
| `clean`         | Both full-backup and binlog cleanup finished. The job runs on startup and is due again after four hours.                                                                                                           |

If another backup is running, the scheduled check reports `already_running` and consumes the
day's slot. Later ticks report `not_due`, not `already_completed`.
A manually triggered full backup can update `/health` without advancing the scheduled `createBackups`
timestamp. Use `/health` to check upload freshness and verify recovery by restoring and replaying.
