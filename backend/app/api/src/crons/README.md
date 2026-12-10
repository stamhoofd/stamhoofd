# API cron telemetry

## SES notifications

- `stamhoofd.email.ses.notifications.failed_after_ack` counts exceptions parsing or handling a
  message after SQS returned successfully from `DeleteMessage`. Labels are `queue` (`bounce`,
  `complaint`, `reply`) and `step` (`parse`, `handle`). Failed receives or deletes, messages without
  a receipt handle, and development reads without deletion do not increment this counter.
  Unsupported or missing contents that the consumer already skips remain skips.
- `stamhoofd.email.ses.notifications.processed` counts notifications for which the bounce or
  complaint handler returned successfully, with `type` set to `bounce` or `complaint`. These are
  processed notifications, including possible SQS duplicates, and may each cover multiple
  recipients. Use AWS SES `Reputation.BounceRate` and `Reputation.ComplaintRate` in CloudWatch for
  authoritative rates.

Unexpected handler errors are reported once at the message boundary. Invalid JSON remains a
processing failure without an exception report. Receive and delete failures propagate to the cron
boundary. Reports and metrics exclude receipt handles, queue URLs and message content.
