# Email delivery metrics

The [API backlog sampler](../../app/api/src/crons/email-backlog-metrics.ts) counts
non-deleted email records in `Queued` or `Sending` with `sendAsEmail` enabled.
`stamhoofd.email.queue.pending.count` counts those records;
`stamhoofd.email.queue.pending.oldest_age.seconds` measures the age of the oldest
record at sample time. Age starts at `queuedAt`, which is reset when a failed
send is explicitly requeued. Older records without `queuedAt` use `sentAt` while
`Sending` if available, otherwise `updatedAt`.

One newsletter addressed to 1,000 recipients contributes one pending record,
even while some recipients have already been sent their copy.
`stamhoofd.email.queue.pending.estimated_recipients` subtracts successes and both
failure counts from each known recipient total, with a minimum of zero per record.
Totals can be provisional until recipients are built, and saved progress can lag.
Unknown totals are excluded. If all pending totals are unknown, the estimate is absent.

The gauges read the same cached snapshot. An empty backlog reports three zeroes.
Before the first sample, or once the latest sample is 15 minutes old, all gauges
are absent. Scrapes do not query the database. Replicas sharing a database see
the same backlog; do not sum their gauges.

## SMTP attempts and outcomes

`stamhoofd.email.smtp.attempts` counts every call to the SMTP transport by
`transport` (`transactional` or `broadcast`) and `outcome` (`accepted` or
`failed`). Messages skipped before SMTP, including whitelist skips, are excluded.

`stamhoofd.email.smtp.accepted` and `stamhoofd.email.smtp.retries_exhausted`
count final results once per message, labeled by the last transport used.
For example, two failed transactional attempts followed by a successful
broadcast attempt add three attempts and one broadcast acceptance. Acceptance
means the SMTP server accepted the message, not that it reached the inbox.

Exception reporting receives the final SMTP error when retries and fallback are
exhausted and emits `email.delivery.failed` with the final transport. Earlier
failures still count as attempts, and callbacks receive the same final result.
