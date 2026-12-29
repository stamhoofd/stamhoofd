import { logs, SeverityNumber } from '@opentelemetry/api';
import type { EmailBuilder, EmailInterfaceRecipient } from '@stamhoofd/email';
import { Email, EmailAddress } from '@stamhoofd/email';
import type {
    EmailContent,
    EmailRecipient as EmailRecipientStruct,
    OrganizationEmail,
    Platform as PlatformStruct,
    Recipient,
} from '@stamhoofd/structures';
import {
    BalanceItem as BalanceItemStruct,
    EmailTemplateType,
    getAppHost,
    getUsedReplacementFiles,
    ReceivableBalanceType,
    replaceEmailHtml,
    replaceEmailText,
    Replacement,
} from '@stamhoofd/structures';
import type { Language } from '@stamhoofd/types/Language';
import { Formatter } from '@stamhoofd/utility';

import { errorDiagnostics, reportException, SimpleError } from '@stamhoofd/common-errors';
import { I18n } from '@stamhoofd/backend-i18n/I18n';
import type { SQLWhere } from '@stamhoofd/node-sql';
import { SQL } from '@stamhoofd/node-sql';
import type { Group, Organization, Webshop } from '@stamhoofd/models';
import {
    CachedBalance,
    EmailRecipient,
    EmailTemplate,
    Member,
    Platform,
    User,
} from '@stamhoofd/models';
import { FileSignService } from '../services/FileSignService.js';
import { TenantContext } from './TenantContext.js';

const logger = logs.getLogger('@stamhoofd/backend');

export type EmailTemplateOptions = {
    type: EmailTemplateType;
    webshop?: Webshop | null;
    group?: Group | null;
    organizationId?: string | null;
};

type EmailTemplateLevel = Record<'groupId' | 'webshopId' | 'organizationId', string | null>;

export async function getEmailTemplate(data: EmailTemplateOptions) {
    const groupId = data.group?.id ?? null;
    const webshopId = data.webshop?.id ?? null;
    const organizationId = data.organizationId ?? null;

    // From most to least specific: the first level that has a template is used
    const levels: EmailTemplateLevel[] = [];

    if (groupId || webshopId) {
        // For the specific group or webshop
        // Also when organizationId is null: otherwise it matches templates of any organization
        levels.push({ groupId, webshopId, organizationId });
    }

    if (organizationId) {
        // Default of the organization
        levels.push({ organizationId, groupId: null, webshopId: null });
    }

    // Default of the platform
    levels.push({ organizationId: null, groupId: null, webshopId: null });

    // Fetch the templates of all levels at once
    const where = levels
        .map((level) =>
            Object.entries(level).reduce(
                (levelWhere: SQLWhere, [column, value]) => levelWhere.and(column, value),
                SQL.where('type', data.type),
            ),
        )
        .reduce((all, levelWhere) => all.or(levelWhere));

    const query = EmailTemplate.select().where(where);
    const templates = await (levels.length === 1 ? query.limit(1) : query).fetch();

    for (const level of levels) {
        const columns = Object.keys(level) as (keyof EmailTemplateLevel)[];
        const template = templates.find((t) =>
            columns.every((column) => t[column] === level[column]),
        );
        if (template) {
            return template;
        }
    }

    if (data.type === EmailTemplateType.RegistrationConfirmation) {
        // Not every platform has a default registration confirmation, so no email is sent
        return;
    }

    void reportException({
        error: new Error(`Missing email template: ${data.type}`),
        boundary: 'backend.email.template',
        logger,
        body:
            STAMHOOFD.environment === 'test' ? undefined : 'Could not find email template for type',
    });
}

export async function canSendFromEmail(fromAddress: string, organization: Organization | null) {
    if (organization) {
        if (
            organization.privateMeta.mailDomain &&
            organization.privateMeta.mailDomainActive &&
            fromAddress.endsWith('@' + organization.privateMeta.mailDomain)
        ) {
            return true;
        }

        if (
            organization.id === (await Platform.getSharedPrivateStruct()).membershipOrganizationId
        ) {
            return canSendFromEmail(fromAddress, null);
        }

        return false;
    }
    const transactionalDomains = Object.values(STAMHOOFD.domains.defaultTransactionalEmail ?? {});
    const broadcastDomains = Object.values(STAMHOOFD.domains.defaultBroadcastEmail ?? {});
    const domains = Formatter.uniqueArray([...transactionalDomains, ...broadcastDomains]);

    for (const domain of domains) {
        if (fromAddress.endsWith('@' + domain)) {
            return true;
        }
    }

    return false;
}

export async function getDefaultEmailFrom(
    organization: Organization | null,
    options: Pick<EmailBuilderOptions, 'type'> & {
        template: Omit<EmailTemplateOptions, 'organizationId' | 'type'>;
    },
) {
    // When choosing sending domain, prefer using the one with the highest reputation
    let preferEmailId: string | null = null;

    if (options.template.group) {
        preferEmailId = options.template.group.privateSettings.defaultEmailId;
    }

    if (options.template.webshop) {
        preferEmailId = options.template.webshop.privateMeta.defaultEmailId;
    }

    if (organization) {
        // Default email address for the chosen email type
        let from = organization.getDefaultFrom(organization.i18n, options.type ?? 'broadcast');

        const sender: OrganizationEmail | undefined =
            (preferEmailId
                ? organization.privateMeta.emails.find((e) => e.id === preferEmailId)
                : null) ??
            organization.privateMeta.emails.find((e) => e.default) ??
            organization.privateMeta.emails[0];
        let replyTo: EmailInterfaceRecipient | undefined = undefined;

        if (sender) {
            replyTo = {
                email: sender.email,
                name: sender.name,
            };

            // Can we send from this e-mail or reply-to?
            if (await canSendFromEmail(sender.email, organization)) {
                from = {
                    email: sender.email,
                    name: sender.name,
                };
                replyTo = undefined;
            }

            // Default to organization name
            if (!from.name) {
                from.name = organization.name;
            }

            if (replyTo) {
                if (!replyTo.name) {
                    replyTo.name = organization.name;
                }
            }
        }

        return {
            from,
            replyTo,
        };
    }
    const platform = await Platform.getSharedPrivateStruct();

    // Default e-mail if no email addresses are configured
    const i18n = new I18n($getLanguage(), $getCountry());
    const transactionalDomain = i18n.localizedDomains.defaultTransactionalEmail();
    const broadcastDomain = i18n.localizedDomains.defaultBroadcastEmail();

    const domain = options.type === 'transactional' ? transactionalDomain : broadcastDomain;
    let from: EmailInterfaceRecipient = {
        email: 'hallo@' + domain,
    };

    // Platform
    const sender: OrganizationEmail | undefined =
        (preferEmailId
            ? platform.privateConfig.emails.find((e) => e.id === preferEmailId)
            : null) ??
        platform.privateConfig.emails.find((e) => e.default) ??
        platform.privateConfig.emails[0];
    let replyTo: EmailInterfaceRecipient | undefined = undefined;

    if (sender) {
        replyTo = {
            email: sender.email,
            name: sender.name,
        };

        // Are we allowed to send an e-mail from this domain?
        if (await canSendFromEmail(sender.email, null)) {
            // Allowed to send from
            from = {
                email: sender.email,
                name: sender.name,
            };
            replyTo = undefined;
        }

        // Default to platform name
        if (!from.name) {
            from.name = platform.config.name;
        }

        if (replyTo) {
            if (!replyTo.name) {
                replyTo.name = platform.config.name;
            }
        }
    }

    return {
        from,
        replyTo,
    };
}

export async function sendEmailTemplate(
    organization: Organization | null,
    options: Omit<
        EmailBuilderOptions,
        'subject' | 'html' | 'from' | 'replyTo' | 'isAccountEmail'
    > & {
        template: Omit<EmailTemplateOptions, 'organizationId'>;
    },
) {
    if (options.template.webshop) {
        options.defaultReplacements = [
            ...(options.defaultReplacements ?? []),
            ...options.template.webshop.meta.getEmailReplacements(),
        ];
    }
    const builder = await getEmailBuilderForTemplate(organization, {
        ...options,
        ...(await getDefaultEmailFrom(organization, options)),
    });
    if (builder) {
        Email.schedule(builder);
    }
}

async function getEmailBuilderForTemplate(
    organization: Organization | null,
    options: Omit<EmailBuilderOptions, 'subject' | 'html' | 'isAccountEmail'> & {
        template: Omit<EmailTemplateOptions, 'organizationId'>;
    },
) {
    const template = await getEmailTemplate({
        ...options.template,
        organizationId: organization?.id ?? null,
    });

    if (!template) {
        return undefined;
    }

    return await getEmailBuilder(organization, {
        ...options,
        subject: template.subject,
        html: template.html,
        translations: template.translations,
        isAccountEmail: accountEmailTypes.has(options.template.type),
    });
}

/**
 * Emails somebody needs to get access to an account or a member, or to notice a change to their account.
 * These are also sent to addresses that unsubscribed from all emails.
 */
const accountEmailTypes: ReadonlySet<EmailTemplateType> = new Set([
    EmailTemplateType.ForgotPassword,
    EmailTemplateType.ForgotPasswordButNoAccount,
    EmailTemplateType.SignupAlreadyHasAccount,
    EmailTemplateType.VerifyEmail,
    EmailTemplateType.VerifyEmailWithoutCode,
    EmailTemplateType.EmailChangedNotification,
    EmailTemplateType.TwoFactorResetNotification,
    EmailTemplateType.TwoFactorResetAdminNotification,
    EmailTemplateType.AdminInvitation,
    EmailTemplateType.AdminInvitationNewUser,
    EmailTemplateType.MemberSecurityCode,
    EmailTemplateType.DeleteAccountConfirmation,
]);

export type EmailAttachmentData = {
    filename: string;
    path?: string;
    href?: string;
    content?: string | Buffer;
    contentType?: string;
    encoding?: string;
    cid?: string;
};

export type EmailBuilderOptions = {
    defaultReplacements?: Replacement[];
    recipients: Recipient[];
    from: EmailInterfaceRecipient;
    replyTo?: EmailInterfaceRecipient | null;
    subject: string;
    html: string;

    /**
     * Full content overrides per language. Recipients with a language that has an override
     * receive that content, all others receive the default subject/html.
     */
    language?: Language | null;
    translations?: Map<Language, EmailContent>;
    attachments?: EmailAttachmentData[];
    type?: 'transactional' | 'broadcast';
    unsubscribeType?: 'all' | 'marketing';
    /** Also send to recipients that unsubscribed from all emails. Bounces and spam complaints are still skipped. */
    isAccountEmail?: boolean;
    fromStamhoofd?: boolean;
    singleBcc?: EmailInterfaceRecipient;
    replaceAll?: { from: string; to: string }[]; // replace in all e-mails, not recipient dependent
    callback?: (error: Error | null) => void; // for each email
    headers?: ReadonlyMap<string, string>;
};

/**
 * Maximum total size of all attachments of a single email (same limit as Email.validateAttachments).
 */
export const MAX_EMAIL_ATTACHMENTS_BYTES = 9.5 * 1024 * 1024;

function getAttachmentBytes(attachment: EmailAttachmentData): number {
    if (!attachment.content) {
        return 0;
    }
    if (typeof attachment.content === 'string') {
        if (attachment.encoding === 'base64') {
            return Math.ceil((attachment.content.length / 4) * 3);
        }
        return Buffer.byteLength(attachment.content);
    }
    return attachment.content.byteLength;
}

/**
 * Attachments for the files of replacements that were replaced in this html body. Files are skipped
 * when they would push the total attachment size of the email above MAX_EMAIL_ATTACHMENTS_BYTES.
 *
 * A file that the replaced html references as `cid:<file.id>` (e.g. `<img src="cid:...">`) becomes
 * an inline attachment with that content id, so the image renders inside the email body.
 */
async function getReplacementAttachments(
    html: string,
    replacements: Replacement[],
    baseAttachments: EmailAttachmentData[],
): Promise<EmailAttachmentData[]> {
    const files = getUsedReplacementFiles(html, replacements);
    if (files.length === 0) {
        return [];
    }

    const replacedHtml = replaceEmailHtml(html, replacements);
    let totalBytes = baseAttachments.reduce(
        (total, attachment) => total + getAttachmentBytes(attachment),
        0,
    );
    const attachments: EmailAttachmentData[] = [];

    for (const file of files) {
        if (totalBytes + file.size > MAX_EMAIL_ATTACHMENTS_BYTES) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Skipping replacement file attachment because the total attachment size would become too large',
            });
            continue;
        }

        let href: string;
        if (file.isPrivate) {
            // Only files with a valid signature get a signed url
            const signed = await file.withSignedUrl();
            if (!signed?.signedUrl) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Could not create a signed url for replacement file attachment',
                });
                continue;
            }
            href = signed.signedUrl;
        } else {
            // The mailer downloads the attachment: a public file is not signed, so its server is only trusted when it is ours
            if (!FileSignService.isStoredOnOwnServer(file)) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Skipping replacement file attachment that is not stored on our own server',
                });
                continue;
            }
            href = file.getPublicPath();
        }

        attachments.push({
            filename: (file.name ?? file.path.split('/').pop() ?? 'attachment')
                .toLowerCase()
                .replace(/[^a-z0-9.]+/g, '-')
                .replace(/^-+/, '')
                .replace(/-+$/, ''),
            href,
            contentType: file.contentType ?? undefined,
            cid: replacedHtml.includes(file.inlineEmailSrc) ? file.id : undefined,
        });
        totalBytes += file.size;
    }

    return attachments;
}

/**
 * @param organization defines replacements and unsubsribe behaviour
 */
/**
 * The unsubscribe page of the dashboard, where the recipient confirms unsubscribing.
 */
export function getDashboardUnsubscribeUrl(data: {
    id: string;
    token: string;
    type: 'all' | 'marketing';
    locale: string | null;
}) {
    return (
        'https://' +
        STAMHOOFD.domains.dashboard +
        '/' +
        (data.locale ? data.locale + '/' : '') +
        'unsubscribe?id=' +
        encodeURIComponent(data.id) +
        '&token=' +
        encodeURIComponent(data.token) +
        '&type=' +
        encodeURIComponent(data.type)
    );
}

export async function getEmailBuilder(
    organization: Organization | null,
    email: EmailBuilderOptions,
) {
    const platform = await Platform.getSharedPrivateStruct();

    // Update recipients
    const cleaned: Recipient[] = [];
    for (const recipient of email.recipients) {
        try {
            const unsubscribeGlobal = await EmailAddress.getWhereHardBounceOrSpam(recipient.email);
            if (unsubscribeGlobal && unsubscribeGlobal.hardBounce) {
                // Ignore
                if (email.callback) {
                    email.callback(
                        new SimpleError({
                            code: 'email_skipped_hard_bounce',
                            message: 'Recipient has hard bounced',
                            human: $t('%ws'),
                        }),
                    );
                }
                continue;
            }

            if (unsubscribeGlobal && unsubscribeGlobal.markedAsSpam) {
                // Ignore
                if (email.callback) {
                    email.callback(
                        new SimpleError({
                            code: 'email_skipped_spam',
                            message: 'Recipient has marked as spam',
                            human: $t('%wt'),
                        }),
                    );
                }
                continue;
            }

            const unsubscribe = await EmailAddress.getOrCreate(
                recipient.email,
                email.fromStamhoofd || !organization ? null : organization.id,
            );
            if (
                (unsubscribe.unsubscribedAll && !email.isAccountEmail) ||
                unsubscribe.hardBounce ||
                unsubscribe.markedAsSpam ||
                !unsubscribe.token ||
                (unsubscribe.unsubscribedMarketing && email.unsubscribeType === 'marketing')
            ) {
                // Ignore
                if (email.callback) {
                    email.callback(
                        new SimpleError({
                            code: 'email_skipped_unsubscribed',
                            message: unsubscribe.unsubscribedAll
                                ? 'Recipient has unsubscribed'
                                : unsubscribe.hardBounce
                                  ? 'Recipient has hard bounced'
                                  : unsubscribe.markedAsSpam
                                    ? 'Recipient has marked as spam'
                                    : 'Recipient has unsubscribed from marketing',
                            human: $t('%1E3'),
                        }),
                    );
                }
                continue;
            }

            // Localize the unsubscribe page to the recipient's language (Organization.i18n is always Dutch)
            const unsubscribeLocale = organization
                ? (await getRecipientI18n(recipient, organization)).locale
                : null;
            const unsubscribeUrl = getDashboardUnsubscribeUrl({
                id: unsubscribe.id,
                token: unsubscribe.token,
                type: email.unsubscribeType ?? 'all',
                locale: unsubscribeLocale,
            });
            recipient.replacements.push(
                Replacement.create({
                    // eslint-disable-next-line secure-coding/no-hardcoded-credentials -- Template placeholder name; the actual URL is generated separately above.
                    token: 'unsubscribeUrl',
                    value: unsubscribeUrl,
                }),
            );

            // One-click unsubscribe (RFC 8058) needs an url that accepts a POST: the unsubscribe page of the dashboard doesn't
            const oneClickUrl = new URL('https://' + STAMHOOFD.domains.api + '/email/unsubscribe');
            oneClickUrl.searchParams.set('id', unsubscribe.id);
            oneClickUrl.searchParams.set('token', unsubscribe.token);
            oneClickUrl.searchParams.set('type', email.unsubscribeType ?? 'all');
            if (unsubscribeLocale) {
                oneClickUrl.searchParams.set('locale', unsubscribeLocale);
            }

            // Override headers
            recipient.headers = new Map([
                ...(email.headers ?? []),
                [
                    'List-Unsubscribe',
                    STAMHOOFD.domains.defaultBroadcastEmail !== undefined
                        ? '<mailto:unsubscribe+' +
                          unsubscribe.id +
                          '@' +
                          STAMHOOFD.domains.defaultBroadcastEmail![''] +
                          `>, <${oneClickUrl.toString()}>`
                        : `<${oneClickUrl.toString()}>`,
                ],
                ['List-Unsubscribe-Post', 'List-Unsubscribe=One-Click'],
            ]);
            cleaned.push(recipient);
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.email.recipient',
                logger,
                body: 'Failed to prepare email recipient',
                attributes: { errorType: errorDiagnostics(error).errorType },
            });
        }
    }

    // The sender registers the attempt for the recipients it gets. The ones that were skipped
    // above never reach it.
    const kept = new Set(cleaned.map((recipient) => recipient.email));
    await EmailAddress.markAttempt(
        email.recipients
            .filter((recipient) => !kept.has(recipient.email))
            .map((recipient) => recipient.email),
    );
    email.recipients = cleaned;

    // The subject and html can differ per recipient language
    const contentCache = new Map<Language | null, { subject: string; html: string }>();
    const tenant = await TenantContext.currentOrRoot.getTenant();
    const resolveContent = (language: Language | null) => {
        if (language === null) {
            // Use the organization or tenant default language
            language = organization?.language ?? tenant.language ?? $getLanguage();
        }
        const cached = contentCache.get(language);
        if (cached) {
            return cached;
        }

        // Strict selection: only use a translation of this email, never fall back to
        // a different template for a missing language (content correctness above language)
        const translation =
            language !== null && language !== email.language
                ? email.translations?.get(language)
                : undefined;
        const subject = translation ? translation.subject : email.subject;
        let html = translation ? translation.html : email.html;

        for (const s of email.replaceAll ?? []) {
            html = html.replaceAll(s.from, s.to);
        }

        const result = { subject, html };
        contentCache.set(language, result);
        return result;
    };

    // Update recipients
    const replacementAttachments = new Map<Recipient, EmailAttachmentData[]>();
    for (const recipient of email.recipients) {
        recipient.replacements = recipient.replacements.slice();

        if (email.defaultReplacements) {
            recipient.replacements.push(...email.defaultReplacements);
        }

        await fillRecipientReplacements(recipient, {
            organization,
            platform,
            from: email.from,
            replyTo: email.replyTo ?? null,
        });

        const content = resolveContent(recipient.language ?? null);
        const attachments = await getReplacementAttachments(
            content.html,
            recipient.replacements,
            email.attachments ?? [],
        );
        if (attachments.length > 0) {
            replacementAttachments.set(recipient, attachments);
        }
    }

    const queue = email.recipients.slice();

    let emailIndex = 0;

    if (queue.length === 0) {
        if (email.callback) {
            email.callback(
                new SimpleError({
                    code: 'no_recipients',
                    message: 'No recipients left',
                }),
            );
        }
    }

    // Create e-mail builder
    const builder: EmailBuilder = () => {
        const recipient = queue.shift();
        if (!recipient) {
            return undefined;
        }

        const content = resolveContent(recipient.language ?? null);
        const replacedHtml = replaceEmailHtml(content.html, recipient.replacements);
        const replacedSubject = replaceEmailText(content.subject, recipient.replacements);

        const extraAttachments = replacementAttachments.get(recipient);
        const attachments = extraAttachments
            ? [...(email.attachments ?? []), ...extraAttachments]
            : email.attachments;

        emailIndex += 1;

        return {
            from: email.from,
            replyTo: email.replyTo ?? undefined,
            bcc: emailIndex === 1 && email.singleBcc ? [email.singleBcc] : undefined,
            to: [
                {
                    // Name will get cleaned by email service
                    name: (recipient.firstName ?? '') + ' ' + (recipient.lastName ?? ''),
                    email: recipient.email,
                },
            ],
            subject: replacedSubject,
            html: replacedHtml ?? undefined,
            attachments,
            headers: recipient.headers,
            type: email.type,
            callback: email.callback,
        };
    };
    return builder;
}

export function mergeReplacement(
    replacementA: Replacement,
    replacementB: Replacement,
): Replacement | false {
    if (replacementA.token !== replacementB.token) {
        return false;
    }

    if (replacementA.token === 'greeting') {
        // Just take the first one
        return replacementA;
    }

    if (replacementA.token === 'unsubscribeUrl') {
        return replacementA;
    }

    if (replacementA.token === 'signInUrl') {
        return replacementA;
    }

    if (replacementA.token === 'loginDetails') {
        // loginDetails are always the same for the same user.
        return replacementA;
    }

    if (replacementA.token === 'objectName') {
        // Add comma if values are not the same
        const aa = replacementA.value.split(', ');

        return Replacement.create({
            token: 'objectName',
            value: Formatter.uniqueArray([...aa, ...replacementB.value.split(', ')]).join(', '),
        });
    }

    return false;
}

/**
 * Remove duplicates
 */
export function cleanReplacements(replacements: Replacement[]) {
    const foundIds: Set<string> = new Set();
    const cleaned: Replacement[] = [];
    for (const r of replacements) {
        if (foundIds.has(r.token)) {
            continue;
        }
        foundIds.add(r.token);
        cleaned.push(r);
    }
    return cleaned;
}

export function removeUnusedReplacements(html: string, replacements: Replacement[]) {
    const cleaned: Replacement[] = [];
    for (const r of cleanReplacements(replacements)) {
        if (html.includes(`{{${r.token}}}`)) {
            cleaned.push(r);
        }
    }
    return cleaned;
}

export function mergeReplacementsIfEqual(
    replacementsA: Replacement[],
    replacementsB: Replacement[],
): Replacement[] | false {
    replacementsA = cleanReplacements(replacementsA);
    replacementsB = cleanReplacements(replacementsB);

    if (replacementsA.length !== replacementsB.length) {
        return false;
    }

    const merged: Replacement[] = [];
    for (const rA of replacementsA) {
        const rB = replacementsB.find((r) => r.token === rA.token);
        if (!rB) {
            return false;
        }

        // Replacements with different files can never merge: merging would drop attachments
        const filesA = rA.files.map((f) => f.id).join(',');
        const filesB = rB.files.map((f) => f.id).join(',');
        if (filesA !== filesB) {
            return false;
        }

        if (rA.html === rB.html && rA.value === rB.value) {
            merged.push(rA);
            continue;
        }

        const m = mergeReplacement(rA, rB);
        if (!m) {
            return false;
        }
        merged.push(m);
    }

    return merged;
}

/**
 * Filter replacements for display in the backend.
 * @param options.forPreview if true, it will hide sensitive information in the preview that could leak information to admin users
 */
export function stripSensitiveRecipientReplacements(
    recipient: Recipient | EmailRecipientStruct | EmailRecipient,
    options: {
        organization: Organization | null;
        willFill?: boolean;
    },
) {
    const { organization } = options;
    // Remove unsubscribeUrl and signInUrl if present
    recipient.replacements = recipient.replacements.filter(
        (r) => r.token !== 'unsubscribeUrl' && r.token !== 'signInUrl',
    );

    if (options.willFill) {
        // Also strip loginDetails, balanceTable and outstandingBalance
        recipient.replacements = recipient.replacements.filter(
            (r) =>
                r.token !== 'balanceTable' &&
                r.token !== 'outstandingBalance' &&
                r.token !== 'loginDetails',
        );
        return;
    }

    // Add dummy unsubscribeUrl
    const dummyUnsubscribeUrl =
        'https://' +
        (organization && STAMHOOFD.userMode === 'organization'
            ? getAppHost('registration', organization, false)
            : STAMHOOFD.domains.dashboard) +
        '/unsubscribe?token=example';
    recipient.replacements.push(
        Replacement.create({
            // eslint-disable-next-line secure-coding/no-hardcoded-credentials -- Template placeholder name, not an authentication token.
            token: 'unsubscribeUrl',
            value: dummyUnsubscribeUrl,
        }),
    );

    // dummy signInUrl
    const dummySignInUrl =
        'https://' +
        (organization && STAMHOOFD.userMode === 'organization'
            ? getAppHost('registration', organization, false)
            : STAMHOOFD.domains.dashboard) +
        '/login';
    recipient.replacements.push(
        Replacement.create({
            token: 'signInUrl',
            value: dummySignInUrl,
        }),
    );

    // Strip security codes (because we list ALL security codes, also from members a viewer might not have access to)
    recipient.replacements = recipient.replacements.map((r) => {
        if (r.token !== 'loginDetails') {
            return r;
        }
        return Replacement.create({
            ...r,
            // Strip <span class="style-inline-code">(.*)</span> and replace content with XXXX-XXXX-XXXX-XXXX
            html: r.html
                ? r.html.replace(
                      /<span class="style-inline-code">.*?<\/span>/g,
                      '<span class="style-inline-code">••••</span>',
                  )
                : r.html,
        });
    });
}

/**
 * Fill and hide replacements that don't make sense for web display to the user
 */
export function stripRecipientReplacementsForWebDisplay(
    recipient: Recipient | EmailRecipientStruct | EmailRecipient,
    options: {
        organization: Organization | null;
    },
) {
    const { organization } = options;
    // Remove unsubscribeUrl if present
    recipient.replacements = recipient.replacements.filter(
        (r) => r.token !== 'unsubscribeUrl' && r.token !== 'loginDetails' && r.token !== 'greeting',
    );

    // Add dummy unsubscribeUrl
    const dummyUnsubscribeUrl =
        'https://' +
        (organization && STAMHOOFD.userMode === 'organization'
            ? getAppHost('registration', organization, false)
            : STAMHOOFD.domains.dashboard);
    recipient.replacements.push(
        Replacement.create({
            // eslint-disable-next-line secure-coding/no-hardcoded-credentials -- Template placeholder name, not an authentication token.
            token: 'unsubscribeUrl',
            value: dummyUnsubscribeUrl,
        }),
    );

    recipient.replacements.push(
        Replacement.create({
            token: 'loginDetails',
            value: '',
        }),
    );

    recipient.replacements.push(
        Replacement.create({
            token: 'greeting',
            value: $t('%1E9'),
        }),
    );
}

/**
 * Build the I18n an email should be rendered in for a specific recipient.
 *
 * Falls back to the current (ambient) locale when the recipient has no language set — so flows
 * that already established a locale (order emails wrapped in I18n.runWithLocale, or the request
 * locale) keep working unchanged.
 */
export async function getRecipientI18n(
    recipient: { language?: Language | null },
    organization: Organization | null,
    options?: { allowedLanguages?: Language[] | null },
): Promise<I18n> {
    const tenant = await TenantContext.currentOrRoot.getTenant();
    let lang = recipient.language ?? organization?.language ?? tenant.language ?? $getLanguage();
    if (options?.allowedLanguages && options.allowedLanguages.length) {
        if (!options.allowedLanguages.includes(lang)) {
            if (options.allowedLanguages.includes($getLanguage())) {
                lang = $getLanguage();
            } else {
                lang = options.allowedLanguages[0];
            }
        }
    }
    return new I18n(lang, organization?.address.country ?? $getCountry());
}

/**
 * Render everything inside `handler` in the recipient's language: all $t / $getLanguage /
 * $getCountry calls (and therefore every generated replacement) use the recipient's locale.
 *
 * This is the single place that binds "a recipient" to "its language" when generating email
 * content. Generate recipient replacements inside this wrapper so new replacements are localized
 * automatically, and pass the provided i18n to helpers that take an explicit locale (e.g. getAppHost).
 */
export async function runWithRecipientLocale<T>(
    recipient: { language?: Language | null },
    organization: Organization | null,
    handler: (i18n: I18n) => T,
    options?: { allowedLanguages?: Language[] | null },
): Promise<T> {
    const i18n = await getRecipientI18n(recipient, organization, options);
    return I18n.runWithLocale(i18n, () => handler(i18n));
}

/**
 * @param options.forPreview if true, it will hide sensitive information in the preview that could leak information to admin users
 */
export async function fillRecipientReplacements(
    recipient: Recipient | EmailRecipientStruct | EmailRecipient,
    options: {
        organization: Organization | null;
        platform?: PlatformStruct;
        from: EmailInterfaceRecipient | null;
        replyTo: EmailInterfaceRecipient | null;
        forPreview?: boolean;
        forceRefresh?: boolean;
        allowedLanguages?: Language[] | null;
    },
) {
    if (!options.platform) {
        options.platform = await Platform.getSharedPrivateStruct();
    }
    const { organization, platform, from, replyTo } = options;

    // Render every recipient replacement (greeting, loginDetails, balance table, URLs...) in the
    // recipient's own language, so translated emails are consistent end-to-end. Any replacement
    // added below is localized automatically; helpers with an explicit locale get the same i18n.
    await runWithRecipientLocale(
        recipient,
        organization,
        async (i18n) => {
            let recipientUser: User | null | undefined = null;
            recipient.replacements = recipient.replacements.slice();
            if (options.forPreview) {
                stripSensitiveRecipientReplacements(recipient, options);
            }

            if (!recipient.email && !recipient.userId) {
                const signInUrl =
                    'https://' +
                    (organization && STAMHOOFD.userMode === 'organization'
                        ? getAppHost('registration', organization, false, i18n)
                        : STAMHOOFD.domains.dashboard) +
                    '/login';
                recipient.replacements.push(
                    Replacement.create({
                        token: 'signInUrl',
                        value: signInUrl,
                    }),
                );

                if (!recipient.replacements.find((r) => r.token === 'loginDetails')) {
                    recipient.replacements.push(
                        Replacement.create({
                            token: 'loginDetails',
                            value: '',
                        }),
                    );
                }
            } else {
                // Default signInUrl
                recipientUser = recipient.userId
                    ? await User.select().where('id', recipient.userId).first(false)
                    : await User.getForAuthentication(organization?.id ?? null, recipient.email!, {
                          allowWithoutAccount: true,
                      });
                if (
                    STAMHOOFD.userMode !== 'platform' &&
                    recipientUser &&
                    recipientUser.organizationId &&
                    recipientUser.organizationId !== (organization?.id ?? null)
                ) {
                    logger.emit({
                        severityNumber: SeverityNumber.WARN,
                        body: 'User organization does not match current organization, ignoring userId',
                    });
                    recipientUser = null;
                }

                let signInUrl: string;
                if (!recipientUser || !recipientUser.hasAccount()) {
                    // We can create a special token
                    if (recipientUser) {
                        signInUrl =
                            'https://' +
                            (organization && STAMHOOFD.userMode === 'organization'
                                ? getAppHost('registration', organization, false, i18n)
                                : STAMHOOFD.domains.dashboard) +
                            '/account-aanmaken?email=' +
                            encodeURIComponent(recipientUser?.email);
                    } else {
                        signInUrl =
                            'https://' +
                            (organization && STAMHOOFD.userMode === 'organization'
                                ? getAppHost('registration', organization, false, i18n)
                                : STAMHOOFD.domains.dashboard) +
                            '/account-aanmaken';
                    }
                } else {
                    signInUrl =
                        'https://' +
                        (organization && STAMHOOFD.userMode === 'organization'
                            ? getAppHost('registration', organization, false, i18n)
                            : STAMHOOFD.domains.dashboard) +
                        '/login?email=' +
                        encodeURIComponent(recipientUser.email);
                }

                recipient.replacements.push(
                    Replacement.create({
                        token: 'signInUrl',
                        value: signInUrl,
                    }),
                );
            }

            if (options.forceRefresh) {
                // Remove loginDetails to force refresh
                recipient.replacements = recipient.replacements.filter(
                    (r) => r.token !== 'loginDetails',
                );
            }

            if (!recipient.replacements.find((r) => r.token === 'loginDetails')) {
                if (recipientUser) {
                    const emailEscaped = `<strong>${Formatter.escapeHtml(recipientUser.email)}</strong>`;
                    const suffixes: string[] = [];
                    const memberIds = await Member.getMemberIdsForUser(recipientUser);
                    const members = await Member.getByIDs(...memberIds);
                    if (members.length > 0) {
                        for (const member of members) {
                            suffixes.push(
                                $t('%1EC', {
                                    firstName: Formatter.escapeHtml(member.firstName),
                                    securityCode: `<span class="style-inline-code">${Formatter.escapeHtml(options.forPreview ? '••••' : Formatter.spaceString(member.details.securityCode ?? '', 4, '-'))}</span>`,
                                }),
                            );
                        }
                    } else {
                        logger.emit({
                            severityNumber: SeverityNumber.INFO,
                            body: 'No member found for user',
                        });
                    }
                    const suffix = suffixes.length > 0 ? ' ' + suffixes.join(' ') : '';
                    recipient.replacements.push(
                        Replacement.create({
                            token: 'loginDetails',
                            value: '',
                            html: recipientUser.hasAccount()
                                ? `<p class="description"><em>${$t('%1EA', { email: emailEscaped })}${suffix}</em></p>`
                                : `<p class="description"><em>${$t('%1EB', { email: emailEscaped })}${suffix}</em></p>`,
                        }),
                    );
                } else {
                    if (recipient.email) {
                        const emailEscaped = `<strong>${Formatter.escapeHtml(recipient.email)}</strong>`;
                        recipient.replacements.push(
                            Replacement.create({
                                token: 'loginDetails',
                                value: '',
                                html: `<p class="description"><em>${$t('%1EB', { email: emailEscaped })}</em></p>`,
                            }),
                        );
                    } else {
                        recipient.replacements.push(
                            Replacement.create({
                                token: 'loginDetails',
                                value: '',
                                html: '',
                            }),
                        );
                    }
                }
            }

            if (options.forceRefresh) {
                // Remove loginDetails to force refresh
                recipient.replacements = recipient.replacements.filter(
                    (r) => r.token !== 'balanceTable' && r.token !== 'outstandingBalance',
                );
            }

            // Load balance of this user
            // todo: only if detected it is used
            if (!recipient.replacements.find((r) => r.token === 'balanceTable')) {
                if (organization && recipientUser) {
                    const balanceItemModels = await CachedBalance.balanceForObjects(
                        organization.id,
                        [recipientUser.id],
                        ReceivableBalanceType.user,
                    );
                    const balanceItems = balanceItemModels.map((i) => i.getStructure());

                    // Get members
                    recipient.replacements.push(
                        Replacement.create({
                            token: 'outstandingBalance',
                            value: Formatter.price(
                                balanceItems.reduce((sum, i) => sum + i.priceOpen, 0),
                            ),
                        }),
                        Replacement.create({
                            token: 'balanceTable',
                            value: '',
                            html: BalanceItemStruct.getDetailsHTMLTable(balanceItems),
                        }),
                    );
                } else {
                    recipient.replacements.push(
                        Replacement.create({
                            token: 'outstandingBalance',
                            value: Formatter.price(0),
                        }),
                        Replacement.create({
                            token: 'balanceTable',
                            value: '',
                            html: BalanceItemStruct.getDetailsHTMLTable([]),
                        }),
                    );
                }
            }

            if (from || replyTo) {
                const fromAddress = replyTo?.email ?? from!.email;

                if (fromAddress) {
                    recipient.replacements.push(
                        Replacement.create({
                            token: 'fromAddress',
                            value: fromAddress,
                        }),
                    );
                }

                const name = replyTo?.name ?? from?.name;
                if (name) {
                    recipient.replacements.push(
                        Replacement.create({
                            token: 'fromName',
                            value: name,
                        }),
                    );
                }
            }

            if (recipient instanceof EmailRecipient) {
                recipient.replacements.push(...recipient.getRecipient().getDefaultReplacements());
            } else {
                recipient.replacements.push(...recipient.getDefaultReplacements());
            }

            if (organization) {
                const extra = organization.meta.getEmailReplacements(organization);
                recipient.replacements.push(...extra);
            }

            // Defaults
            const extra = platform.config.getEmailReplacements(platform);
            recipient.replacements.push(...extra);

            // Remove duplicates
            cleanReplacements(recipient.replacements);
        },
        options,
    );
}
