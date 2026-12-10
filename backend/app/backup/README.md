# Stamhoofd Backup service

The backup service is a service that periodically creates a backup of the local MySQL server and stores it in encrypted form to an external object storage like S3.

## Upload health and recovery

[`GET /health`](src/endpoints/HealthEndpoint.ts) checks the latest full backup's age (25 hours)
and minimum size, the latest binlog backup pass's age (10 minutes), and replication health
when running on a replica. The `backup_full`, `backup_binlogs`, and `backup_clean` worker
metrics describe work in the [backup service](src/crons.ts). A binlog pass processes files
currently listed by MySQL and can reuse previously stored objects. Its timestamp does not
prove that the archive is continuous from a selected dump or that any object can be restored.

### Existing recovery coverage

The private `stamhoofd/devops` repository owns `stam devops mysql restore` and
`restore-binlogs` (`devops/cli/commands/devops/mysql/`), documented in `devops/README.md`
under **Restoring a backup**. `devops/src/scripts/mysql.ts` orchestrates the restore;
`devops/src/helpers/download-backup.ts` downloads and decrypts the stored artifacts.
`devops/src/helpers/mysql-restore.ts` checks for gaps and duplicates within the selected
binlog files, requires a final partial log when restoring without a cutoff, and excludes
already executed GTIDs during replay. These checks do not establish that the first selected
log covers the dump boundary or that the requested cutoff was reached. The `restore` script
can also fall back to a dump-only restore if the binlog directory is missing.

The DevOps `restore.test.ts` covers CLI validation and flag parsing. No scheduled isolated
drill or drill results were found in the reviewed sources. The development CLI's
`stam db restore` replaces a local Docker data volume and does not exercise these artifacts.

### DevOps handoff

Extend the existing DevOps restore workflow and its runbook. Use the download and replay
helpers above to verify continuity from the selected snapshot through the intended
endpoint. Make missing logs or an unreached cutoff fail the drill, including when the
ordinary restore would fall back to the dump. Verify these failure paths and the handling
of a stale final partial log with synthetic data.

Use a disposable, isolated MySQL target that cannot reach deployed databases or services.
For each backup source in scope, verify download, decryption, import and replay with data
checks; for a point-in-time drill, verify changes before the cutoff are present and changes
after it are absent. Record the last successful drill, its outcome, the latest verified
recoverable point (and gap to the drill's reference time), and elapsed time from drill start
to validated recovery. Confirm cadence and recovery point/time objectives with DevOps, and
verify that missing, failed, or out-of-objective drills reach operators independently of
upload alerts. Keep artifact names, GTIDs, credentials and restored data out of telemetry.
