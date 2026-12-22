import { logs } from '@opentelemetry/api';
import type { I18n } from '@stamhoofd/backend-i18n/I18n';
import { reportException } from '@stamhoofd/common-errors';
import type { MemberWithUsersRegistrationsAndGroups } from '@stamhoofd/models';
import { Organization, User } from '@stamhoofd/models';
import type { EmailRecipient, MemberWithRegistrationsBlob } from '@stamhoofd/structures';
import { EmailTemplateType, getAppHost, Replacement } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { AuthenticatedStructures } from '../../helpers/AuthenticatedStructures.js';
import { ContextInstance } from '../../helpers/Context.js';
import { getRecipientI18n, sendEmailTemplate } from '../../helpers/EmailBuilder.js';

const logger = logs.getLogger('@stamhoofd/backend');

/** Who we email about the judicial record extract of a member, and the link they get. */
export class JudicialRecordEmailService {
    /** Each with a link that opens the upload flow in the member portal. */
    static async getRecipients(
        member: MemberWithRegistrationsBlob,
        organization: Organization | null,
    ): Promise<EmailRecipient[]> {
        const { details } = member;
        const emails = details.getNotificationEmails().map((email) => email.toLowerCase());

        // An adult can share an address with a parent without access, who would then match too
        const recipients = member
            .getEmailRecipients(
                details.calculatedParentsHaveAccess
                    ? ['member', 'parents', 'unverified']
                    : ['member', 'unverified'],
            )
            .filter(({ email }) => email && emails.includes(email.toLowerCase()));

        for (const recipient of recipients) {
            recipient.replacements.push(
                Replacement.create({
                    token: 'judicialRecordUrl',
                    value: this.getUploadUrl(
                        member.id,
                        organization,
                        await getRecipientI18n(recipient, organization),
                    ),
                }),
            );
        }

        return recipients;
    }

    static getUploadUrl(memberId: string, organization: Organization | null, i18n: I18n): string {
        const host = getAppHost('registration', organization, false, i18n);

        // The portal accepts the path of every language
        return `https://${host}/start/strafregister/${encodeURIComponent(memberId)}`;
    }

    /**
     * Tell the member why their extract was rejected.
     *
     * Sent directly instead of as an `Email` model: everyone who can read the sent emails of the organization would
     * be able to read the comment.
     *
     * Never throws, because the review is already saved.
     */
    static async sendRejection(
        member: MemberWithUsersRegistrationsAndGroups,
        comment: string,
    ): Promise<void> {
        try {
            const organization = member.organizationId
                ? ((await Organization.getByID(member.organizationId)) ?? null)
                : null;

            // As the system, because the reviewer does not always have access to the email addresses
            const { members } = await ContextInstance.startForUser(
                await User.getSystem(),
                organization,
                () => AuthenticatedStructures.membersBlob([member]),
            );
            const recipients = await this.getRecipients(members[0], organization);

            await sendEmailTemplate(organization, {
                recipients: recipients.map((recipient) => recipient.getRecipient()),
                template: { type: EmailTemplateType.JudicialRecordRejected },
                defaultReplacements: [
                    Replacement.create({
                        token: 'feedbackText',
                        html: `<p class="pre-wrap"><em>${Formatter.escapeHtml(comment)}</em></p>`,
                    }),
                ],
                type: 'transactional',
            });
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.judicial_record_email.rejection',
                logger,
                body: 'Failed to send the judicial record rejection email',
            });
        }
    }
}
