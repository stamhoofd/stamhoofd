import { WorkerMetrics } from '@stamhoofd/node-application/worker-metrics';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Counter } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { registerCron } from '@stamhoofd/crons';
import type { CronJobResult } from '@stamhoofd/crons';
import { Email, EmailAddress } from '@stamhoofd/email';
import { AuditLog, EmailRecipient, Organization } from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogSource,
    AuditLogType,
} from '@stamhoofd/structures';
import { ForwardHandler } from '../helpers/ForwardHandler.js';
import { Email as EmailModel } from '@stamhoofd/models';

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
    sender: string;
}) {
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
}) {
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
export function readHeaders(message: any): Map<string, string> {
    try {
        const mail = message.mail;
        const headers = new Map<string, string>();
        if (mail && typeof mail === 'object' && mail !== null && Array.isArray(mail.headers)) {
            for (const header of mail.headers) {
                if (
                    typeof header?.name === 'string' &&
                    header.name &&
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

export async function handleBounce(message: any) {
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
                    ((recipient.diagnosticCode as string)
                        .toLowerCase()
                        .includes('invalid domain') ||
                        (recipient.diagnosticCode as string)
                            .toLowerCase()
                            .includes('unable to lookup dns')))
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

export async function handleComplaint(message: any) {
    if (message.complaint) {
        const headers = readHeaders(message);
        const b = message.complaint;
        const source = message.mail.source;
        const organization: Organization | undefined = source
            ? await Organization.getByEmail(source)
            : undefined;

        const type: 'abuse' | 'auth-failure' | 'fraud' | 'not-spam' | 'other' | 'virus' =
            b.complaintFeedbackType;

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
                severityNumber: SeverityNumber.ERROR,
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

async function handleForward(message: any) {
    if (message.mail && message.content && message.receipt) {
        const content = message.content;
        const receipt = message.receipt as {
            recipients: string[];
            spamVerdict: { status: 'PASS' | string };
            virusVerdict: { status: 'PASS' | string };
            spfVerdict: { status: 'PASS' | string };
            dkimVerdict: { status: 'PASS' | string };
            dmarcVerdict: { status: 'PASS' | string };
        };

        const options = await ForwardHandler.handle(content, receipt);
        if (options) {
            if (STAMHOOFD.environment !== 'development') {
                Email.send(options);
            }
        }
    } else {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Missing mail, content or receipt field',
        });
    }
}

let sharedClient: SQSClient | null = null;
function getClient() {
    if (!sharedClient) {
        sharedClient = new SQSClient({});
    }
    return sharedClient;
}

type QueueRole = 'bounce' | 'complaint' | 'reply';

export async function readFromQueue(queue: QueueRole, queueUrl: string) {
    logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Checking notifications' });

    const client = getClient();

    const cmd = new ReceiveMessageCommand({
        MaxNumberOfMessages: 10,
        QueueUrl: queueUrl,
    });

    const messages = await client.send(cmd);
    let didProcess = 0;
    if (messages.Messages) {
        for (const message of messages.Messages) {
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
            didProcess += 1;

            let outcome: 'success' | 'skipped' | 'error' = 'skipped';
            let step: 'parse' | 'handle' = 'parse';
            try {
                if (message.Body) {
                    // decode the JSON value
                    const bounce = JSON.parse(message.Body);

                    if (bounce.Message) {
                        const message = JSON.parse(bounce.Message);

                        // Docs: https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html
                        if (message.bounce) {
                            step = 'handle';
                            await handleBounce(message);
                            notificationsProcessed?.add(1, { type: 'bounce' });
                            outcome = 'success';
                        } else if (message.complaint) {
                            step = 'handle';
                            await handleComplaint(message);
                            notificationsProcessed?.add(1, { type: 'complaint' });
                            outcome = 'success';
                        }
                        // Read message content
                        // https://docs.aws.amazon.com/ses/latest/dg/receiving-email-notifications-contents.html
                        else if (message.mail && message.content && message.receipt) {
                            step = 'handle';
                            await handleForward(message);
                            outcome = 'success';
                        } else {
                            logger.emit({
                                severityNumber: SeverityNumber.INFO,
                                body: 'Unsupported message',
                            });
                        }
                    } else {
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: "'Message' field missing",
                        });
                    }
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Message Body missing in bounce',
                    });
                }
            } catch (error) {
                outcome = 'error';
                if (acknowledged) {
                    failedAfterAck?.add(1, { queue, step });
                }
                if (step === 'handle') {
                    void reportException('backend.ses.notification', error);
                }
                logger.emit({
                    eventName: 'ses.notification.failed',
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Failed to process SES message',
                    attributes: { queue, step },
                });
            } finally {
                finish?.(outcome);
            }
        }
    }

    if (didProcess) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Processed SES queue messages',
            attributes: { queue, messageCount: didProcess },
        });
    } else {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'No message to process from queue',
        });
    }
    return didProcess;
}

async function readAllFromQueue(queue: QueueRole, queueUrl: string) {
    let readCount = 0;
    while (readCount < 20) {
        const didProcess = await readFromQueue(queue, queueUrl);
        if (!didProcess) {
            break;
        }
        readCount += didProcess;
    }
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Finished processing SES queue messages',
        attributes: { queue, messageCount: readCount },
    });
    return true;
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
