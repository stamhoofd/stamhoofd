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
