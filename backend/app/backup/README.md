# Stamhoofd Backup service

The backup service is a service that periodically creates a backup of the local MySQL server and stores it in encrypted form to an external object storage like S3.

## Upload health and recovery

[`GET /health`](src/endpoints/HealthEndpoint.ts) checks the latest full backup's age (25 hours)
and minimum size, the latest binlog backup pass's age (10 minutes), and replication health
when running on a replica. The `backup_full`, `backup_binlogs`, and `backup_clean` worker
metrics describe work in the [backup service](src/crons.ts). A binlog pass processes files
currently listed by MySQL and can reuse previously stored objects. Its timestamp does not
prove that the archive is continuous from a selected dump or that any object can be restored.

See [Verifying recovery](https://github.com/stamhoofd/devops/blob/main/README.md#verifying-recovery) for restore checks and drill guidance.
