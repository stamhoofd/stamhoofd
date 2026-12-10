# API cron telemetry

## SES notifications

`checkBounces`, `checkComplaints` and `checkReplies` finish a pass after an empty SQS batch or
after reading at least 20 messages. A completed pass can include skipped or failed messages.
Outside development, the consumer deletes each message that has a receipt handle before parsing
it; processing failures after that point will not cause the consumer to retry the message.

- `stamhoofd.email.ses.notifications.failed_after_ack` counts exceptions parsing or handling a
  message after SQS returned successfully from `DeleteMessage`. Labels are `queue` (`bounce`,
  `complaint`, `reply`) and `step` (`parse`, `handle`). Failed receives or deletes, messages without
  a receipt handle, and development reads without deletion do not increment this counter.
  Unsupported or missing contents that the consumer already skips remain skips.
- `stamhoofd.email.ses.notifications.processed` counts notifications for which the bounce or
  complaint handler returned successfully, with `type` set to `bounce` or `complaint`.
  A notification can cover zero or more recipients and can be counted again on redelivery.
  This metric does not require SQS deletion. Use AWS SES `Reputation.BounceRate` and
  `Reputation.ComplaintRate` in CloudWatch for authoritative rates.

Unexpected handler errors are reported at the message boundary. Parse failures, including invalid
JSON, are logged without an exception report. Receive and delete failures abort the pass and
propagate to the cron boundary. SES metrics use only the labels listed above; exception reports
follow the [shared exception reporting contract](../../../../../packages/common/errors/README.md).
