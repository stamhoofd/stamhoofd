import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Counter } from '@opentelemetry/api';
import { errorDiagnostics, reportException, shouldReportError } from '@stamhoofd/common-errors';
import { registerCron } from '@stamhoofd/crons';
import type { CronJobResult } from '@stamhoofd/crons';
import { Email, EmailAddress } from '@stamhoofd/email';
import { AuditLog, Email as EmailModel, EmailRecipient, Organization } from '@stamhoofd/models';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import {
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogSource,
    AuditLogType,
} from '@stamhoofd/structures';
import { ForwardHandler } from '../helpers/ForwardHandler.js';

const logger = logs.getLogger('@stamhoofd/backend');

const messageWorker = new WorkerMetrics('ses_message');
let failedAfterAck: Counter | undefined;
let notificationsProcessed: Counter | undefined;
onApplicationMeter((meter) => {
    failedAfterAck = meter?.createCounter('stamhoofd.email.ses.notifications.failed_after_ack');
    notificationsProcessed = meter?.createCounter('stamhoofd.email.ses.notifications.processed');
});

registerCron('checkComplaints', checkComplaints, { trackObligation: true });
registerCron('checkReplies', checkReplies, { trackObligation: true });
registerCron('checkBounces', checkBounces, { trackObligation: true });

type SesRecipient = { emailAddress: string; diagnosticCode?: string };

/** Fields used from the SES payload embedded in the SNS `Message` string. */
type SesNotification = {
    notificationType?: string;
    mail: {
        source?: string;
        commonHeaders?: { subject?: string };
    };
    bounce?: {
        feedbackId: string;
        bounceType: string;
        bounceSubType?: string;
        bouncedRecipients: SesRecipient[];
    };
    complaint?: {
        feedbackId: string;
        complaintFeedbackType?: string;
        complainedRecipients: SesRecipient[];
    };
    content?: string;
    receipt?: Parameters<typeof ForwardHandler.handle>[1];
};

async function saveLog({
    email,
    organization,
    type,
    subType,
    subject,
    response,
    sender,
    id,
}: {
    id: string;
    email: string;
    organization: Organization | undefined;
    type: AuditLogType;
    subType?: string;
    subject: string;
    response: string;
    sender: string | undefined;
}): Promise<void> {
    if (!id || typeof id !== 'string') {
        throw new Error('Invalid AWS SES id received');
    }

    const log = new AuditLog();
    log.organizationId = organization?.id ?? null;
    log.externalId = 'aws-ses-message-' + id.toString();
    log.type = type;
    log.source = AuditLogSource.System;
    log.objectId = email;
    log.replacements = new Map([
        [
            'e',
            AuditLogReplacement.create({
                value: email || '',
                type: AuditLogReplacementType.EmailAddress,
            }),
        ],
        ['subType', AuditLogReplacement.key(subType || 'unknown')],
        ['subject', AuditLogReplacement.string(subject)],
        [
            'sender',
            AuditLogReplacement.create({
                value: sender,
                type: AuditLogReplacementType.EmailAddress,
            }),
        ],
    ]);

    if (response) {
        log.replacements.set('response', AuditLogReplacement.longText(response));
    }

    // Check if we already logged this bounce
    const existing = await AuditLog.select().where('externalId', log.externalId).first(false);
    if (existing) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Already logged this bounce, skipping',
        });
        return;
    }

    await log.save();
}

async function storeEmailStatus({
    headers,
    type,
    message,
}: {
    headers: ReadonlyMap<string, string>;
    type: 'hard-bounce' | 'soft-bounce' | 'complaint';
    message: string;
}): Promise<void> {
    const emailId = headers.get('x-email-id');
    const recipientId = headers.get('x-email-recipient-id');

    if (emailId && recipientId) {
        // check
        const emailRecipient = await EmailRecipient.select()
            .where('id', recipientId)
            .where('emailId', emailId)
            .first(false);

        if (!emailRecipient) {
            logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Email recipient not found' });
            return;
        }

        let isNew = true;

        switch (type) {
            case 'hard-bounce': {
                if (emailRecipient.hardBounceError) {
                    isNew = false;
                }
                emailRecipient.hardBounceError = message;
                break;
            }
            case 'soft-bounce': {
                if (emailRecipient.softBounceError) {
                    isNew = false;
                }
                emailRecipient.softBounceError = message;
                break;
            }
            case 'complaint': {
                if (emailRecipient.spamComplaintError) {
                    isNew = false;
                }
                emailRecipient.spamComplaintError = message;
                break;
            }
        }

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Marking email recipient' });
        if (await emailRecipient.save()) {
            if (isNew) {
                await EmailModel.bumpNotificationCount(emailId, type);
            }
        }
    }
}

/** Keeps nonempty string SES headers as literal, case-insensitive keys; the last duplicate wins. */
export function readHeaders(message: unknown): Map<string, string> {
    try {
        const mail =
            message && typeof message === 'object' && 'mail' in message ? message.mail : undefined;
        const headers = new Map<string, string>();
        if (mail && typeof mail === 'object' && 'headers' in mail && Array.isArray(mail.headers)) {
            const entries: unknown[] = mail.headers;
            for (const header of entries) {
                if (
                    header &&
                    typeof header === 'object' &&
                    'name' in header &&
                    typeof header.name === 'string' &&
                    header.name &&
                    'value' in header &&
                    typeof header.value === 'string' &&
                    header.value
                ) {
                    headers.set(header.name.toLowerCase(), header.value);
                }
            }
        } else {
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Missing mail headers' });
        }
        return headers;
    } catch (error) {
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'Failed to read headers',
            attributes: { errorType: errorDiagnostics(error).errorType },
        });
        return new Map();
    }
}

/** SES can report a recipient as "Name <email>"; returns only the email address. */
function readRecipientEmail(recipient: { emailAddress: string }): string {
    const addresses = Email.parseEmailStr(recipient.emailAddress);
    if (addresses.length !== 1) {
        // Ambiguous or unparseable: keep the reported value
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: 'Could not read recipient email address',
        });
        return recipient.emailAddress;
    }
    return addresses[0];
}

/** Apply bounce status to each recipient; permanent failures also block future sends. */
export async function handleBounce(message: SesNotification): Promise<void> {
    if (message.bounce) {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Handling bounce message' });
        const headers = readHeaders(message);

        const b = message.bounce;
        // Block all receivers that generate a permanent bounce
        const type = b.bounceType;
        const subtype = b.bounceSubType;
        const source = message.mail.source;

        // try to find organization that is responsible for this e-mail address

        for (const recipient of b.bouncedRecipients) {
            const email = readRecipientEmail(recipient);

            if (
                type === 'Permanent' ||
                (recipient.diagnosticCode &&
                    (recipient.diagnosticCode.toLowerCase().includes('invalid domain') ||
                        recipient.diagnosticCode.toLowerCase().includes('unable to lookup dns')))
            ) {
                const organization: Organization | undefined = source
                    ? await Organization.getByEmail(source)
                    : undefined;
                const emailAddress = await EmailAddress.getOrCreate(
                    email,
                    organization?.id ?? null,
                );
                emailAddress.hardBounce = true;
                await emailAddress.save();

                await storeEmailStatus({
                    headers,
                    type: 'hard-bounce',
                    message: recipient.diagnosticCode || 'Permanent bounce',
                });

                await saveLog({
                    id: b.feedbackId,
                    email,
                    organization,
                    type: AuditLogType.EmailAddressHardBounced,
                    subType: subtype || 'unknown',
                    sender: source,
                    response: recipient.diagnosticCode || '',
                    subject: message.mail.commonHeaders?.subject || '',
                });
            } else if (type === 'Transient') {
                const organization: Organization | undefined = source
                    ? await Organization.getByEmail(source)
                    : undefined;

                await storeEmailStatus({
                    headers,
                    type: 'soft-bounce',
                    message: recipient.diagnosticCode || 'Soft bounce',
                });

                await saveLog({
                    id: b.feedbackId,
                    email,
                    organization,
                    type: AuditLogType.EmailAddressSoftBounced,
                    subType: subtype || 'unknown',
                    sender: source,
                    response: recipient.diagnosticCode || '',
                    subject: message.mail.commonHeaders?.subject || '',
                });
            }
        }
    } else {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: "'bounce' field missing in bounce message",
        });
    }
}

/** Update recipient spam flags, including reversals reported as `not-spam`. */
export async function handleComplaint(message: SesNotification): Promise<void> {
    if (message.complaint) {
        const headers = readHeaders(message);
        const b = message.complaint;
        const source = message.mail.source;
        const organization: Organization | undefined = source
            ? await Organization.getByEmail(source)
            : undefined;

        const type = b.complaintFeedbackType;

        for (const recipient of b.complainedRecipients) {
            const email = readRecipientEmail(recipient);
            const emailAddress = await EmailAddress.getOrCreate(email, organization?.id ?? null);
            emailAddress.markedAsSpam = type !== 'not-spam';
            await emailAddress.save();

            if (type !== 'not-spam') {
                await storeEmailStatus({
                    headers,
                    type: 'complaint',
                    message: recipient.diagnosticCode || type || 'Complaint',
                });

                if (type === 'virus' || type === 'fraud') {
                    await saveLog({
                        id: b.feedbackId,
                        email,
                        organization,
                        type: AuditLogType.EmailAddressFraudComplaint,
                        subType: type || 'unknown',
                        sender: source,
                        response: recipient.diagnosticCode || '',
                        subject: message.mail.commonHeaders?.subject || '',
                    });
                } else {
                    await saveLog({
                        id: b.feedbackId,
                        email,
                        organization,
                        type: AuditLogType.EmailAddressMarkedAsSpam,
                        subType: type || 'unknown',
                        sender: source,
                        response: recipient.diagnosticCode || '',
                        subject: message.mail.commonHeaders?.subject || '',
                    });
                }
            }
        }

        if (type === 'virus' || type === 'fraud') {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Received virus or fraud complaint',
            });
            if (STAMHOOFD.environment !== 'development') {
                Email.sendWebmaster({
                    subject: 'Received a ' + type + ' email notification',
                    text:
                        'We received a ' +
                        type +
                        ' notification for an e-mail from the organization: ' +
                        organization?.name +
                        '. Please check and adjust if needed.\n',
                });
            }
        }
    } else {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Missing complaint field' });
    }
}

let sharedClient: SQSClient | null = null;
function getClient(): SQSClient {
    if (!sharedClient) {
        sharedClient = new SQSClient({});
    }
    return sharedClient;
}

type QueueRole = 'bounce' | 'complaint' | 'reply';

/**
 * Read one SQS batch and delete each message with a receipt handle before parsing it,
 * except in development. Parse and handler failures are recorded per message and
 * processing continues with the next message.
 *
 * @param queue - Logical queue role used in telemetry.
 * @param queueUrl - SQS URL to receive from and delete from.
 * @returns The number of messages read, including skips and processing failures.
 * @throws If SQS fails to receive a batch or delete a message.
 */
export async function readFromQueue(queue: QueueRole, queueUrl: string): Promise<number> {
    logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Checking notifications' });

    const client = getClient();

    const cmd = new ReceiveMessageCommand({
        MaxNumberOfMessages: 10,
        QueueUrl: queueUrl,
    });

    const { Messages: messages = [] } = await client.send(cmd);
    for (const message of messages) {
        logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Received message' });

        const finish = messageWorker.start();
        let acknowledged = false;
        if (message.ReceiptHandle && STAMHOOFD.environment !== 'development') {
            const deleteCmd = new DeleteMessageCommand({
                QueueUrl: queueUrl,
                ReceiptHandle: message.ReceiptHandle,
            });

            try {
                await client.send(deleteCmd);
                acknowledged = true;
            } catch (error) {
                finish?.('error');
                throw error;
            }
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Deleted from queue',
            });
        }

        let outcome: 'success' | 'skipped' | 'error' = 'skipped';
        let step: 'parse' | 'handle' = 'parse';
        try {
            if (!message.Body) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Message Body missing',
                });
                continue;
            }

            const envelope = JSON.parse(message.Body) as { Message?: unknown };
            if (envelope.Message === undefined || envelope.Message === '') {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: "'Message' field missing",
                });
                continue;
            }
            if (typeof envelope.Message !== 'string') {
                throw new TypeError('SNS Message must be a string');
            }

            const notification = JSON.parse(envelope.Message) as SesNotification;
            // https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html
            if (notification.bounce) {
                step = 'handle';
                await handleBounce(notification);
                notificationsProcessed?.add(1, { type: 'bounce' });
            } else if (notification.complaint) {
                step = 'handle';
                await handleComplaint(notification);
                notificationsProcessed?.add(1, { type: 'complaint' });
            }
            // https://docs.aws.amazon.com/ses/latest/dg/receiving-email-notifications-contents.html
            else if (notification.mail && notification.content && notification.receipt) {
                step = 'handle';
                const options = await ForwardHandler.handle(
                    notification.content,
                    notification.receipt,
                );
                if (options && STAMHOOFD.environment !== 'development') {
                    Email.send(options);
                }
            } else {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Unsupported message',
                });
                continue;
            }
            outcome = 'success';
        } catch (error) {
            outcome = 'error';
            if (acknowledged) {
                failedAfterAck?.add(1, { queue, step });
            }
            const failure = {
                eventName: 'ses.notification.failed',
                body: 'Failed to process SES message',
                attributes: { queue, step },
            };
            if (step === 'handle' && shouldReportError(error)) {
                void reportException({
                    error,
                    boundary: 'backend.ses.notification',
                    logger,
                    ...failure,
                });
            } else {
                logger.emit({
                    ...failure,
                    severityNumber: SeverityNumber.WARN,
                });
            }
        } finally {
            finish?.(outcome);
        }
    }

    if (messages.length) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Processed SES queue messages',
            attributes: { queue, messageCount: messages.length },
        });
    } else {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'No message to process from queue',
        });
    }
    return messages.length;
}

/** Stop on an empty batch or once this pass has read at least 20 messages. */
async function readAllFromQueue(queue: QueueRole, queueUrl: string): Promise<void> {
    let readCount = 0;
    while (readCount < 20) {
        const batchSize = await readFromQueue(queue, queueUrl);
        if (!batchSize) {
            break;
        }
        readCount += batchSize;
    }
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Finished processing SES queue messages',
        attributes: { queue, messageCount: readCount },
    });
}

async function checkBounces(): Promise<CronJobResult> {
    if (!STAMHOOFD.AWS_ACCESS_KEY_ID || !STAMHOOFD.AWS_BOUNCE_QUEUE_URL) {
        return 'not_configured';
    }

    await readAllFromQueue('bounce', STAMHOOFD.AWS_BOUNCE_QUEUE_URL);
}

async function checkReplies(): Promise<CronJobResult> {
    if (!STAMHOOFD.AWS_ACCESS_KEY_ID || !STAMHOOFD.AWS_FORWARDING_QUEUE_URL) {
        return 'not_configured';
    }

    await readAllFromQueue('reply', STAMHOOFD.AWS_FORWARDING_QUEUE_URL);
}

async function checkComplaints(): Promise<CronJobResult> {
    if (!STAMHOOFD.AWS_ACCESS_KEY_ID || !STAMHOOFD.AWS_COMPLAINTS_QUEUE_URL) {
        return 'not_configured';
    }

    await readAllFromQueue('complaint', STAMHOOFD.AWS_COMPLAINTS_QUEUE_URL);
}
