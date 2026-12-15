import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Counter } from '@opentelemetry/api';
import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { I18n } from '@stamhoofd/backend-i18n/I18n';
import { onApplicationMeter } from '@stamhoofd/node-application/metrics';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { DataValidator, Formatter, sleep } from '@stamhoofd/utility';
import { convert } from 'html-to-text';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { EmailAddress } from '../models/EmailAddress.js';
import type { EmailInterfaceRecipient } from '../models/EmailInterfaceRecipient.js';

export type { EmailInterfaceRecipient } from '../models/EmailInterfaceRecipient.js';

const logger = logs.getLogger('@stamhoofd/email');

let smtpAttempts: Counter | undefined;
let smtpAccepted: Counter | undefined;
let smtpRetriesExhausted: Counter | undefined;
onApplicationMeter((meter) => {
    smtpAttempts = meter?.createCounter('stamhoofd.email.smtp.attempts', {
        description: 'SMTP attempts by transport and outcome, including retries and fallback',
    });
    smtpAccepted = meter?.createCounter('stamhoofd.email.smtp.accepted', {
        description: 'Messages accepted by the SMTP transport',
    });
    smtpRetriesExhausted = meter?.createCounter('stamhoofd.email.smtp.retries_exhausted', {
        description: 'Messages that exhausted SMTP retries',
    });
});

export type EmailInterfaceBase = {
    to: EmailInterfaceRecipient[];
    bcc?: EmailInterfaceRecipient[];
    replyTo?: EmailInterfaceRecipient;
    subject: string;
    text?: string;
    html?: string;
    attachments?: {
        filename: string;
        path?: string;
        href?: string;
        content?: string | Buffer;
        contentType?: string;
        encoding?: string;
        cid?: string;
    }[];
    retryCount?: number;
    type?: 'transactional' | 'broadcast';
    /** Header names remain literal keys until conversion to Nodemailer's transport object. */
    headers?: ReadonlyMap<string, string> | null;
    callback?: (error: unknown | null) => void;
};

export type EmailInterface = EmailInterfaceBase & {
    from: EmailInterfaceRecipient;
};

/// An email builder is called until it returns undefined. This allows to reduce memory usage for an e-mail with multiple recipients
export type EmailBuilder = () => EmailInterface | undefined;

export type InternalEmailData = {
    from: string;
    bcc: string | undefined;
    replyTo: string | undefined;
    to: string;
    subject: string;
    text?: string;
    html?: string;
    attachments?: {
        filename: string;
        path?: string;
        href?: string;
        content?: string | Buffer;
        contentType?: string;
        cid?: string;
    }[];
    headers?: Record<string, string>;
};

function emailObjectToString(email: null | undefined): undefined;
function emailObjectToString(email: EmailInterfaceRecipient): string;
function emailObjectToString(
    email: EmailInterfaceRecipient | null | undefined,
): string | undefined {
    if (!email) {
        return;
    }
    if (email.name) {
        const cleaned = Formatter.emailSenderName(email.name);
        if (cleaned.length < 2) {
            return email.email;
        }
        return '"' + email.name.replaceAll('"', '') + '" <' + email.email + '>';
    }
    return email.email;
}

function emailObjectsToString(emails: EmailInterfaceRecipient[]): string | undefined {
    if (emails.length === 0) {
        return;
    }
    return emails.map(emailObjectToString).join(', ');
}

class EmailStatic {
    transporter: Transporter;
    transactionalTransporter: Transporter;
    rps = 14;

    currentQueue: EmailBuilder[] = [];
    sending = false;

    setupIfNeeded() {
        if (this.transporter) {
            return;
        }

        if (STAMHOOFD.environment === 'test') {
            throw new Error(
                'When using Email in tests, make sure to use EmailMocker.infect() in jest.setup.ts',
            );
        }

        if (!STAMHOOFD.SMTP_HOST || !STAMHOOFD.SMTP_PORT) {
            throw new Error('Missing environment variables to send emails');
        }

        // create reusable transporter object using the default SMTP transport
        this.transporter = nodemailer.createTransport({
            pool: true,
            host: STAMHOOFD.SMTP_HOST,
            port: STAMHOOFD.SMTP_PORT,
            auth: {
                user: STAMHOOFD.SMTP_USERNAME, // generated ethereal user
                pass: STAMHOOFD.SMTP_PASSWORD, // generated ethereal password
            },
        });

        // create reusable transporter object using the default SMTP transport
        this.transactionalTransporter = nodemailer.createTransport({
            pool: true,
            host: STAMHOOFD.TRANSACTIONAL_SMTP_HOST,
            port: STAMHOOFD.TRANSACTIONAL_SMTP_PORT,
            auth: {
                user: STAMHOOFD.TRANSACTIONAL_SMTP_USERNAME, // generated ethereal user
                pass: STAMHOOFD.TRANSACTIONAL_SMTP_PASSWORD, // generated ethereal password
            },
        });

        // verify connection configuration
        this.transporter.verify((error) => {
            if (error) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'SMTP server not working',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            } else {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'SMTP server is ready to take our messages',
                });
            }
        });

        // verify connection configuration
        this.transactionalTransporter.verify((error) => {
            if (error) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Transactional SMTP server not working',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            } else {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Transactional SMTP server is ready to take our messages',
                });
            }
        });
    }

    private sendNextIfNeeded() {
        if (!this.sending) {
            if (this.currentQueue.length === 0) {
                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'mail queue is empty' });
                return;
            }
            let next = this.currentQueue[0]();

            while (next === undefined) {
                this.currentQueue.shift();
                if (this.currentQueue.length === 0) {
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'mail queue is empty',
                    });
                    return;
                }
                next = this.currentQueue[0]();
            }

            this.sending = true;
            this.doSend(next)
                .catch((e: unknown) => {
                    void reportException('backend.email.process_queue', e);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Failed to process queued email',
                        attributes: { errorType: errorDiagnostics(e).errorType },
                    });
                    if (next.callback) {
                        next.callback(e);
                    }
                })
                .finally(() => {
                    this.sending = false;
                    this.sendNextIfNeeded();
                });
        }
    }

    parseTo(to: string | EmailInterfaceRecipient[]): EmailInterfaceRecipient[] {
        if (typeof to === 'string') {
            return this.parseEmailStr(to).map((email) => ({ email }));
        }

        // Filter invalid email addresses
        return to.filter((r) => DataValidator.isEmailValid(r.email));
    }

    /**
     * Get the raw email
     */
    parseEmailStr(emailStr: string): string[] {
        let insideQuote = false;
        let escaped = false;
        let inAddr = false;
        let email = '';
        let didFindAddr = false;
        let cleanedStr = '';

        const addresses: string[] = [];

        function endAddress() {
            let m: string;
            if (didFindAddr) {
                m = email.trim();
            } else {
                m = cleanedStr.trim();
            }
            if (DataValidator.isEmailValid(m)) {
                addresses.push(m);
            }
            didFindAddr = false;
            email = '';
            inAddr = false;
            insideQuote = false;
            escaped = false;
            cleanedStr = '';
        }

        // eslint-disable-next-line @typescript-eslint/prefer-for-of
        for (let index = 0; index < emailStr.length; index++) {
            const shouldEscape = escaped;
            if (escaped) {
                escaped = false;
            }
            const character = emailStr[index];
            if (insideQuote) {
                if (character === '\\') {
                    escaped = true;
                    continue;
                }
            }

            if (!shouldEscape) {
                if (character === '"') {
                    if (insideQuote) {
                        insideQuote = false;
                        continue;
                    }
                    insideQuote = true;
                    continue;
                }

                if (!insideQuote) {
                    if (character === '<') {
                        inAddr = true;
                        continue;
                    }

                    if (character === '>') {
                        inAddr = false;
                        didFindAddr = true;
                        continue;
                    }

                    if (character === ',') {
                        // End previous address
                        endAddress();
                        continue;
                    }
                }
            }

            if (inAddr) {
                email += character;
            }
            cleanedStr += character;
        }

        endAddress();
        return addresses;
    }

    private matchWhitelist(email: string, whitelist: string[]) {
        if (!whitelist.includes('*') && !whitelist.includes('*@*')) {
            const l = email.toLowerCase();
            if (whitelist.includes(l)) {
                return true;
            }

            const domainIndex = l.indexOf('@');
            const domain = l.substring(domainIndex);

            if (whitelist.includes('*' + domain)) {
                return true;
            }

            if (STAMHOOFD.environment === 'production') {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Email recipient filtered by whitelist',
                });
            }
            return false;
        }

        return true;
    }

    private filterWhitelist(recipients: EmailInterfaceRecipient[], whitelist: string[]) {
        if (!whitelist.includes('*') && !whitelist.includes('*@*')) {
            return recipients.filter((mail) => {
                return this.matchWhitelist(mail.email, whitelist);
            });
        }

        return recipients;
    }

    /**
     * Count each SMTP call on its actual transport, including retries. Only the
     * final transport records acceptance or exhaustion. Skips count as neither.
     */
    private async doSend(data: EmailInterface): Promise<void> {
        let recipients = data.to.filter(({ email }) => DataValidator.isEmailValid(email));

        // Check if this email is not marked as spam
        // Filter recipients if bounced or spam
        if (recipients.length === 0) {
            // Invalid string
            logger.emit({ severityNumber: SeverityNumber.WARN, body: 'No recipients for email' });

            try {
                data.callback?.(
                    new SimpleError({
                        code: 'invalid_email_address',
                        message: 'Invalid email address',
                        human: $t('%1Mi'),
                    }),
                );
            } catch (error) {
                void reportException('backend.email.callback', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Error in email callback',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
            return;
        }

        // Check spam and bounces
        recipients = await EmailAddress.filterSendTo(recipients);

        if (recipients.length === 0) {
            // Invalid string
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'All email recipients filtered due to hard bounce or spam',
            });

            try {
                data.callback?.(
                    new SimpleError({
                        code: 'all_filtered',
                        message: 'All recipients are filtered due to hard bounce or spam',
                        human: data.to.length > 1 ? $t('%G4') : $t('%1E7'),
                    }),
                );
            } catch (error) {
                void reportException('backend.email.callback', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Error in email callback',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
            return;
        }

        // Filter by environment
        if (
            STAMHOOFD.environment !== 'production' ||
            (STAMHOOFD.WHITELISTED_EMAIL_DESTINATIONS &&
                STAMHOOFD.WHITELISTED_EMAIL_DESTINATIONS.length > 0)
        ) {
            const whitelist = STAMHOOFD.WHITELISTED_EMAIL_DESTINATIONS ?? [];
            recipients = this.filterWhitelist(recipients, whitelist);
        }

        const to = emailObjectsToString(recipients);

        if (!to || recipients.length === 0) {
            // Invalid string
            try {
                data.callback?.(
                    new SimpleError({
                        code: 'email_skipped_whitelist',
                        message: 'All recipients are filtered due to environment',
                        human: data.to.length > 1 ? $t('%G5') : $t('%1E8'),
                    }),
                );
            } catch (error) {
                void reportException('backend.email.callback', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'Error in email callback',
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });
            }
            return;
        }

        // Clean bcc
        let bccRecipients: EmailInterfaceRecipient[] = [];
        if (data.bcc) {
            // Filter
            bccRecipients.push(
                ...(await EmailAddress.filterSendTo(
                    data.bcc.filter(({ email }) => DataValidator.isEmailValid(email)),
                )),
            );

            // Filter by environment
            if (
                STAMHOOFD.environment !== 'production' ||
                (STAMHOOFD.WHITELISTED_EMAIL_DESTINATIONS &&
                    STAMHOOFD.WHITELISTED_EMAIL_DESTINATIONS.length > 0)
            ) {
                const whitelist = STAMHOOFD.WHITELISTED_EMAIL_DESTINATIONS ?? [];
                bccRecipients = this.filterWhitelist(bccRecipients, whitelist);
            }
        }
        this.setupIfNeeded();

        // send mail with defined transport object
        const mail: InternalEmailData = {
            from: emailObjectToString(data.from), // sender address
            bcc: emailObjectsToString(bccRecipients),
            replyTo: data.replyTo ? emailObjectToString(data.replyTo) : undefined,
            to,
            subject: data.subject.substring(0, 1000), // Subject line
            text: data.text, // plain text body
        };

        if (data.attachments) {
            mail.attachments = data.attachments;
        }

        if (data.headers) {
            mail.headers = Object.fromEntries(data.headers);
        }

        if (data.html) {
            mail.html = data.html;

            if (!data.text) {
                mail.text = convert(data.html, {
                    wordwrap: null,
                    selectors: [{ selector: 'ul', options: { itemPrefix: ' - ' } }],
                });
            }
        }

        if (!DataValidator.isEmailValid(data.from.email)) {
            throw new Error('Invalid sender email address');
        }

        // Can we send from the transactional email server?
        if (STAMHOOFD.TRANSACTIONAL_WHITELIST !== undefined && data.type === 'transactional') {
            if (!this.matchWhitelist(data.from.email, STAMHOOFD.TRANSACTIONAL_WHITELIST)) {
                // Not supported
                data.type = 'broadcast';
            }
        }

        const transport = data.type === 'transactional' ? 'transactional' : 'broadcast';
        const transporter =
            transport === 'transactional' ? this.transactionalTransporter : this.transporter;
        mail.headers = {
            ...mail.headers,
            ...(transport === 'transactional'
                ? STAMHOOFD.TRANSACTIONAL_SMTP_HEADERS
                : STAMHOOFD.SMTP_HEADERS),
        };

        try {
            await transporter.sendMail(mail);
        } catch (e: unknown) {
            smtpAttempts?.add(1, { transport, outcome: 'failed' });
            if (STAMHOOFD.environment !== 'test') {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Failed to send email',
                    attributes: { type: transport, errorType: errorDiagnostics(e).errorType },
                });

                // Sleep 1 second to give servers some time to fix possible rate limits
                await sleep(1000);
            }

            // Reschedule twice (at maximum) to fix temporary connection issues
            data.retryCount = (data.retryCount ?? 0) + 1;

            if (data.retryCount <= 2) {
                if (data.type === 'transactional' && data.retryCount === 2) {
                    data.type = 'broadcast';
                }
                this.send(data);
            } else {
                smtpRetriesExhausted?.add(1, { transport });
                void reportException('backend.email.delivery', e);
                logger.emit({
                    eventName: 'email.delivery.failed',
                    severityNumber: SeverityNumber.ERROR,
                    attributes: { type: transport },
                });
                try {
                    if (data.callback) {
                        data.callback(e);
                    }
                } catch (error) {
                    void reportException('backend.email.callback', error);
                    logger.emit({
                        severityNumber: SeverityNumber.ERROR,
                        body: 'Error in email failure callback',
                        attributes: { errorType: errorDiagnostics(error).errorType },
                    });
                }

                // Email address is not verified.
                if (STAMHOOFD.environment === 'production') {
                    if (data.from.email !== this.getWebmasterFromEmail().email) {
                        this.sendWebmaster({
                            subject: $t('%G6'),
                            text:
                                $t('%G7', { email: data.from.email, to: mail.to }) +
                                ': \n\n' +
                                e +
                                '\n\n' +
                                (mail.text ?? ''),
                            type: data.type === 'transactional' ? 'broadcast' : 'transactional',
                        });
                    }
                }
            }
            return;
        }

        smtpAttempts?.add(1, { transport, outcome: 'accepted' });
        smtpAccepted?.add(1, { transport });
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Email sent',
            attributes: { type: transport },
        });

        if (STAMHOOFD.environment === 'development') {
            await sleep(100);
        }

        try {
            data.callback?.(null);
        } catch (error) {
            void reportException('backend.email.callback', error);
            logger.emit({
                severityNumber: SeverityNumber.ERROR,
                body: 'Error in email callback',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }

    getWebmasterFromEmail() {
        return {
            name: Formatter.capitalizeFirstLetter(STAMHOOFD.platformName ?? 'Stamhoofd'),
            email:
                'webmaster@' +
                new I18n(
                    Language.Dutch,
                    Country.Belgium,
                ).localizedDomains.defaultTransactionalEmail(),
        };
    }

    getQuickFromEmail(country: Country) {
        return {
            name: Formatter.capitalizeFirstLetter(STAMHOOFD.platformName ?? 'Stamhoofd'),
            email:
                'hallo@' +
                new I18n(Language.Dutch, country).localizedDomains.defaultTransactionalEmail(),
        };
    }

    getWebmasterToEmail() {
        return {
            name: 'Stamhoofd',
            email: 'webmaster@stamhoofd.be',
        };
    }

    /**
     * Send an email to the webmaster
     */
    sendWebmaster(data: Omit<EmailInterfaceBase, 'to'>) {
        const mail = Object.assign(data, {
            from: this.getWebmasterFromEmail(),
            to: [this.getWebmasterToEmail()],
            type: data.type ?? 'transactional',
        });
        this.send(mail);
    }

    send(data: EmailInterface) {
        let didSend = false;

        this.schedule(() => {
            if (didSend) {
                return undefined;
            }
            didSend = true;
            return data;
        });
    }

    schedule(builder: EmailBuilder) {
        this.currentQueue.push(builder);
        this.sendNextIfNeeded();
    }

    wait() {
        return new Promise<void>((resolve) => {
            this.schedule(() => {
                resolve();
                return undefined;
            });
        });
    }
}

export const Email = new EmailStatic();
