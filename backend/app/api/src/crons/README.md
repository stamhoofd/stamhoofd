# API cron telemetry

## Scheduled passes

The [shared cron metrics](../../../../shared/crons/README.md) measure completion per job and
process. Use each job's schedule and item-level outcomes to interpret its `worker` series:

| `worker`                                                           | What a completed pass means                                                                                                                                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkReservedUntil`                                               | The expired reservation check returned.                                                                                                                                                                                      |
| `checkPayments`, `checkOldPayments`, `checkOldDirectDebitPayments` | The job finished checking its selected batch of pending payments. A batch can be empty or have individual failures.                                                                                                          |
| `invoices`                                                         | The saved iterator reached the end of the organization scan. A tick that only advances the iterator is `incomplete`. Outside development, the scan is due from the 10th of the month after a five-hour startup grace period. |
| `stripe-invoices`                                                  | The application-fee invoice check ran. A seller without a company consumes the daily check but reports `not_configured` for the rest of that day.                                                                            |
| `settlement-sync`                                                  | The nightly settlement pass returned. It runs in production from 05:00 to 06:00 Brussels time. Check the `settlement_reconciliation` outcome for payout or fee failures even when the cron timestamp advances.               |

Invoice jobs can continue past individual failures. Check `invoice_create` outcomes for payment
invoices and the application-fee error events for failed days or payers. The invoicing code reports
unexpected errors at the catch where it continues; expected domain rejections stay in the job's
existing feedback.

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
