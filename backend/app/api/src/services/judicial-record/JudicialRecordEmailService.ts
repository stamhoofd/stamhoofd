import type { I18n } from '@stamhoofd/backend-i18n/I18n';
import type { Organization } from '@stamhoofd/models';
import type { EmailRecipient, MemberWithRegistrationsBlob } from '@stamhoofd/structures';
import { getAppHost, Replacement } from '@stamhoofd/structures';
import { getRecipientI18n } from '../../helpers/EmailBuilder.js';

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
}
