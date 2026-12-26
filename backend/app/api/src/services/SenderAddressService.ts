import { I18n } from '@stamhoofd/backend-i18n/I18n';
import type { EmailInterfaceRecipient } from '@stamhoofd/email';
import type { Organization } from '@stamhoofd/models';
import { Platform } from '@stamhoofd/models';
import type { OrganizationEmail } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { createHash } from 'node:crypto';

const MAX_LOCAL_PART_LENGTH = 64;

/**
 * Chooses the From address for emails sent in name of a sender (an email address of an organization or the platform).
 *
 * We never set a Reply-To header: a Reply-To on another domain than the From address
 * (often a free provider such as Gmail) raises the spam score.
 * If we cannot send from the address of the sender, we send from an address on our own domain
 * that contains a code for the sender. Replies to that address are forwarded to the sender by the ForwardHandler.
 */
export class SenderAddressService {
    static async getFrom(
        organization: Organization | null,
        options: {
            sender: EmailInterfaceRecipient | null;
            type: 'transactional' | 'broadcast';
        },
    ): Promise<EmailInterfaceRecipient> {
        const { sender, type } = options;
        const name =
            sender?.name ||
            (organization
                ? organization.name
                : (await Platform.getSharedPrivateStruct()).config.name);

        if (sender && (await this.canSendFrom(sender.email, organization))) {
            return { email: sender.email, name };
        }

        const i18n = organization?.i18n ?? new I18n($getLanguage(), $getCountry());
        const domain =
            type === 'transactional'
                ? i18n.localizedDomains.defaultTransactionalEmail()
                : i18n.localizedDomains.defaultBroadcastEmail();

        let localPart = organization
            ? 'noreply-' + organization.uri
            : type === 'transactional'
              ? 'hallo'
              : 'noreply';

        if (sender) {
            const withCode = localPart + '+' + this.getSenderCode(sender.email);
            if (withCode.length <= MAX_LOCAL_PART_LENGTH) {
                localPart = withCode;
            }
        }

        return { email: localPart + '@' + domain, name };
    }

    static async canSendFrom(
        fromAddress: string,
        organization: Organization | null,
    ): Promise<boolean> {
        if (organization) {
            if (
                organization.privateMeta.mailDomain &&
                organization.privateMeta.mailDomainActive &&
                fromAddress.endsWith('@' + organization.privateMeta.mailDomain)
            ) {
                return true;
            }

            if (
                organization.id ===
                (await Platform.getSharedPrivateStruct()).membershipOrganizationId
            ) {
                return this.canSendFrom(fromAddress, null);
            }

            return false;
        }
        return this.getDefaultDomains().some((domain) => fromAddress.endsWith('@' + domain));
    }

    private static getDefaultDomains(): string[] {
        return Formatter.uniqueArray([
            ...Object.values(STAMHOOFD.domains.defaultTransactionalEmail ?? {}),
            ...Object.values(STAMHOOFD.domains.defaultBroadcastEmail ?? {}),
        ]);
    }

    static getSenderCode(email: string): string {
        return createHash('sha256')
            .update(email.trim().toLowerCase())
            .digest('hex')
            .substring(0, 8);
    }

    /**
     * Returns the sender whose code is in the address a reply was sent to.
     */
    static findSender(address: string, senders: OrganizationEmail[]): OrganizationEmail | null {
        const localPart = address.substring(0, address.lastIndexOf('@'));
        const plus = localPart.lastIndexOf('+');
        if (plus === -1) {
            return null;
        }
        const code = localPart.substring(plus + 1).toLowerCase();
        return senders.find((s) => this.getSenderCode(s.email) === code) ?? null;
    }

    /**
     * Whether the address is one of the default addresses the platform sends from (when not sending for an organization).
     */
    static isPlatformAddress(address: string): boolean {
        const at = address.lastIndexOf('@');
        const domain = address.substring(at + 1).toLowerCase();
        const localPart = address.substring(0, at).split('+')[0].toLowerCase();

        if (localPart !== 'hallo' && localPart !== 'noreply') {
            return false;
        }

        return this.getDefaultDomains().includes(domain);
    }
}
