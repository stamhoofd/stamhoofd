import { logs, SeverityNumber } from '@opentelemetry/api';
/* eslint-disable @typescript-eslint/no-unsafe-argument */

import type { EmailInterface, EmailInterfaceRecipient } from '@stamhoofd/email';
import { Email, EmailAddress } from '@stamhoofd/email';
import { Organization, Platform } from '@stamhoofd/models';
import { Formatter } from '@stamhoofd/utility';
import { simpleParser } from 'mailparser';
import { OrganizationAdminService } from '../services/OrganizationAdminService.js';
import { SenderAddressService } from '../services/SenderAddressService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class ForwardHandler {
    static async handle(
        content: any,
        receipt: {
            recipients: string[];
            spamVerdict: { status: 'PASS' | string };
            virusVerdict: { status: 'PASS' | string };
            spfVerdict: { status: 'PASS' | string };
            dkimVerdict: { status: 'PASS' | string };
            dmarcVerdict: { status: 'PASS' | string };
        },
    ) {
        const recipients = receipt.recipients;
        const email: string | undefined = recipients[0];
        // Platform addresses (noreply@, hallo@) are never matched with an organization that has the same uri
        const isPlatformAddress = email ? SenderAddressService.isPlatformAddress(email) : false;
        const organization: Organization | undefined =
            email && !isPlatformAddress ? await Organization.getByEmail(email) : undefined;

        const parsed = await simpleParser(content);
        const from = parsed.from?.value[0]?.address;

        if (from && from.endsWith('amazonses.com') && organization) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Bounce emails from AWS SES for organizations are not forwarded',
            });
            return;
        }

        // Unsubscribe email?
        for (const domain of Object.values(STAMHOOFD.domains.defaultBroadcastEmail ?? {})) {
            if (email && email?.startsWith('unsubscribe+') && email.endsWith('@' + domain)) {
                // Get id
                const id = email.substring('unsubscribe+'.length, email.indexOf('@' + domain));
                const model = await EmailAddress.getByID(id);

                if (model) {
                    logger.emit({
                        severityNumber: SeverityNumber.DEBUG,
                        body: 'Received an unsubscribe request',
                    });
                    if (model.unsubscribedAll) {
                        // Ignore
                        return;
                    }
                    model.unsubscribedAll = true;
                    await model.save();
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Received an unsubscribe request for an unknown address',
                    });

                    // Forward
                    return {
                        from: Email.getWebmasterFromEmail(),
                        to: [Email.getWebmasterToEmail()],
                        subject: 'E-mail unsubscribe mislukt',
                        text:
                            'Beste,\n\nEr werd een unsubscribe gemeld op ' +
                            email +
                            ' die niet kon worden verwerkt. Gelieve dit na te kijken.\n\nStamhoofd',
                    };
                }
                return;
            }
        }

        if (
            receipt.spamVerdict.status !== 'PASS' ||
            receipt.virusVerdict.status !== 'PASS' ||
            !(receipt.spfVerdict.status == 'PASS' || receipt.dkimVerdict.status == 'PASS')
        ) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Email forwarding skipped: failed spam, virus or sender verification',
            });
            return;
        }

        // Send a new e-mail
        let defaultEmail: EmailInterfaceRecipient[] = [Email.getWebmasterToEmail()];
        let organizationEmails: EmailInterfaceRecipient[] = [];
        const platform = await Platform.getShared();
        const extraDescription =
            $t('%Fq') + ' ' + email + $t('%Fr') + ' ' + platform.config.name + ' ' + $t('%Fs');

        function doBounce() {
            if (!from) {
                return;
            }

            if (from.endsWith('@amazonses.com')) {
                // Ignore
                return;
            }

            // Send back to receiver without including the original message to avoid spam
            return {
                from: email
                    ? {
                          email,
                      }
                    : Email.getWebmasterToEmail(),
                to: [{ email: from }],
                subject: 'Ongeldig e-mailadres',
                text:
                    'Beste,\n\nDe vereniging die je probeert te bereiken via ' +
                    email +
                    ' is helaas niet bereikbaar via dit e-mailadres. Dit e-mailadres wordt enkel gebruikt voor het versturen van automatische e-mails in naam van een vereniging. Probeer de vereniging te contacteren via een ander e-mailadres.\n\nBedankt.',
            };
        }

        if (organization) {
            // Forward to the email address the original email was sent in name of
            const sender = SenderAddressService.findSender(email, organization.privateMeta.emails);
            organizationEmails = sender
                ? [{ name: sender.name, email: sender.email }]
                : await OrganizationAdminService.getReplyEmails(organization);
            if (organizationEmails.length === 0) {
                if (STAMHOOFD.environment === 'test') {
                    // ignore
                } else {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'Missing reply emails for organization',
                    });
                }
                return doBounce();
            } else {
                defaultEmail = organizationEmails;
            }
        } else if (isPlatformAddress) {
            const emails = (await Platform.getSharedPrivateStruct()).privateConfig.emails;
            const sender =
                SenderAddressService.findSender(email, emails) ??
                emails.find((e) => e.default) ??
                emails[0];
            if (!sender) {
                return doBounce();
            }
            defaultEmail = [{ name: sender.name, email: sender.email }];
        } else {
            return doBounce();
        }

        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Forwarding email' });

        let html: string | undefined = undefined;

        if (typeof parsed.html === 'string') {
            // Search for body
            const body = parsed.html.toLowerCase().indexOf('<body');

            if (body !== -1) {
                const endTag = parsed.html.indexOf('>', body);
                html =
                    parsed.html.substring(0, endTag + 1) +
                    '<p><i>' +
                    Formatter.escapeHtml(extraDescription) +
                    '<br><br></i></p>' +
                    parsed.html.substring(endTag + 1);
            } else {
                html =
                    '<p><i>' +
                    Formatter.escapeHtml(extraDescription) +
                    '<br><br></i></p>' +
                    parsed.html;
            }
        }

        const options: EmailInterface = {
            from: email
                ? {
                      email,
                  }
                : Email.getWebmasterToEmail(),
            to: defaultEmail,
            replyTo: parsed.from?.text
                ? {
                      email: parsed.from?.text,
                  }
                : undefined,
            subject: parsed.subject ?? 'Doorgestuurd bericht',
            text: parsed.text ? extraDescription + '\n\n' + parsed.text : undefined,
            html: html,
            attachments: parsed.attachments.flatMap((a) => {
                if (a.cid) {
                    // Already done inline in html
                    return [];
                }
                return [
                    {
                        filename: a.filename ?? '',
                        content: a.content.toString('utf-8'),
                        contentType: a.contentType,
                    },
                ];
            }),
        };

        return options;
    }
}
