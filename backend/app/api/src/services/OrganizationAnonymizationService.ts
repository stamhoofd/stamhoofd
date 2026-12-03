import { SimpleError } from '@stamhoofd/common-errors';
import {
    BalanceItem,
    Email,
    Invoice,
    Member,
    MergedMember,
    MollieToken,
    Order,
    Organization,
    Payment,
    Platform,
    Registration,
    STInvoice,
    StripeAccount,
    User,
    Webshop,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import type { File } from '@stamhoofd/structures';
import {
    BalanceItemRelationType,
    OrganizationPrivateMetaData,
    StripeMetaData,
} from '@stamhoofd/structures';
import { AuditLogService } from './AuditLogService.js';
import { DeletionLogService } from './DeletionLogService.js';
import { FileDeletionService } from './FileDeletionService.js';

/**
 * Removes the personal data of a terminated organization.
 *
 * The organization itself is never deleted: we have to keep our own bookkeeping (its name and address,
 * our invoices and the payments, balance items and fees between the organization and us).
 * Orders, payments and balance items of the organization are kept without personal data for statistics.
 */
export class OrganizationAnonymizationService {
    /**
     * Safe to run again for an organization that was already (partially) anonymized.
     */
    static async anonymize(organization: Organization) {
        if (STAMHOOFD.userMode === 'platform') {
            // Members and users are shared between all organizations of a platform
            throw new Error('Anonymizing an organization is not supported in platform mode');
        }

        if (await this.isSeller(organization)) {
            throw new SimpleError({
                code: 'organization_is_seller',
                message: 'Cannot anonymize an organization that charges other organizations',
            });
        }

        // Log first: if a backup from before the anonymization is restored, it is anonymized again
        await DeletionLogService.add('organization', organization.id);

        // Files first: once the data is gone, we no longer know which files belonged to it.
        // If this fails, nothing is marked as anonymized and the next run starts over.
        await this.deleteFiles(organization.id);

        // The changes below would otherwise be logged, including the data we are removing
        await AuditLogService.disable(async () => {
            await this.deleteEmails(organization.id);
            await this.deleteUsers(organization.id);
            await this.deleteMembers(organization.id);
            await this.anonymizeOrders(organization.id);
            await this.anonymizePayments(organization.id);
            await this.deleteInvoices(organization.id);
            await this.deleteOtherData(organization.id);

            organization.active = false;
            organization.website = null;
            organization.registerDomain = null;
            organization.privateMeta = OrganizationPrivateMetaData.create({});
            organization.serverMeta.privateDKIMKey = undefined;
            organization.serverMeta.publicDKIMKey = undefined;
            organization.serverMeta.ssoConfiguration = null;
            organization.anonymizedAt = new Date();
            await organization.save();
        });

        console.log('Anonymized organization', organization.id, organization.name);
    }

    /**
     * What other organizations owe or paid to an organization is not ours to remove, and the
     * organization that sells the packages is never terminated.
     */
    static async isSeller(organization: Organization): Promise<boolean> {
        const platform = await Platform.getSharedPrivateStruct();
        if (organization.id === platform.membershipOrganizationId) {
            return true;
        }

        for (const model of [BalanceItem, Payment, Invoice]) {
            const sold = await model
                .select()
                .where('organizationId', organization.id)
                .where('payingOrganizationId', '!=', null)
                .first(false);
            if (sold) {
                return true;
            }
        }

        return false;
    }

    private static async deleteFiles(organizationId: string) {
        const files: File[] = [];

        for await (const email of Email.select().where('organizationId', organizationId).all()) {
            files.push(...FileDeletionService.findPrivateFiles(email.attachments));
        }
        for await (const member of Member.select().where('organizationId', organizationId).all()) {
            files.push(...FileDeletionService.findPrivateFiles(member.details));
        }
        for await (const member of MergedMember.select()
            .where('organizationId', organizationId)
            .all()) {
            files.push(...FileDeletionService.findPrivateFiles(member.details));
        }
        for await (const registration of Registration.select()
            .where('organizationId', organizationId)
            .all()) {
            files.push(...FileDeletionService.findPrivateFiles(registration.recordAnswers));
        }
        for await (const order of Order.select().where('organizationId', organizationId).all()) {
            files.push(...FileDeletionService.findPrivateFiles(order.data));
        }

        // The invoices the organization created for its own customers
        for await (const invoice of Invoice.select()
            .where('organizationId', organizationId)
            .all()) {
            if (invoice.pdf) {
                files.push(invoice.pdf);
            }
            if (invoice.xml) {
                files.push(invoice.xml);
            }
        }

        await FileDeletionService.deleteFiles(files);
        await FileDeletionService.deleteFolder('anonymous/' + organizationId);

        const users = await User.select('id').where('organizationId', organizationId).fetch();
        for (const user of users) {
            await FileDeletionService.deleteFolder('users/' + user.id);
        }
    }

    private static async deleteEmails(organizationId: string) {
        await Database.delete('DELETE FROM `email_recipients` WHERE `organizationId` = ?', [
            organizationId,
        ]);

        // Also deletes the remaining recipients
        await Database.delete('DELETE FROM `emails` WHERE `organizationId` = ?', [organizationId]);
        await Database.delete('DELETE FROM `email_templates` WHERE `organizationId` = ?', [
            organizationId,
        ]);

        // Unsubscribes only matter for this organization. Bounces and spam complaints block the address for everyone.
        await Database.delete(
            'DELETE FROM `email_addresses` WHERE `organizationId` = ? AND COALESCE(`hardBounce`, 0) = 0 AND COALESCE(`markedAsSpam`, 0) = 0',
            [organizationId],
        );
    }

    private static async deleteUsers(organizationId: string) {
        const organizationUsers = 'SELECT `id` FROM `users` WHERE `organizationId` = ?';

        // Emails and payments of other organizations (e.g. ours) can refer to these users
        await Database.update(
            'UPDATE `email_recipients` SET `userId` = NULL WHERE `userId` IN (' +
                organizationUsers +
                ')',
            [organizationId],
        );
        await Database.update(
            'UPDATE `payments` SET `adminUserId` = NULL WHERE `adminUserId` IN (' +
                organizationUsers +
                ')',
            [organizationId],
        );
        await Database.delete('DELETE FROM `users` WHERE `organizationId` = ?', [organizationId]);

        // Accounts that don't belong to the organization only lose their access
        for (const admin of await User.getAdmins(organizationId)) {
            admin.permissions?.organizationPermissions.delete(organizationId);
            await admin.save();
        }
    }

    private static async deleteMembers(organizationId: string) {
        await Database.update(
            'UPDATE `email_recipients` SET `memberId` = NULL WHERE `memberId` IN (SELECT `id` FROM `members` WHERE `organizationId` = ?)',
            [organizationId],
        );
        await Database.delete('DELETE FROM `documents` WHERE `organizationId` = ?', [
            organizationId,
        ]);
        await Database.delete('DELETE FROM `document_templates` WHERE `organizationId` = ?', [
            organizationId,
        ]);
        await Database.delete('DELETE FROM `merged_members` WHERE `organizationId` = ?', [
            organizationId,
        ]);

        // Also deletes the registrations, responsibilities and platform memberships of the members
        await Database.delete('DELETE FROM `members` WHERE `organizationId` = ?', [organizationId]);
    }

    private static async anonymizeOrders(organizationId: string) {
        for await (const order of Order.select().where('organizationId', organizationId).all()) {
            order.data.removePersonalData();
            order.data.address = null;
            order.data.comments = '';
            for (const item of order.data.cart.items) {
                item.uitpasNumbers = [];
            }
            order.userId = null;
            await order.save();
        }

        await Database.update(
            'UPDATE `webshop_tickets` SET `scannedBy` = NULL WHERE `organizationId` = ?',
            [organizationId],
        );
        await Database.delete(
            'DELETE FROM `webshop_uitpas_numbers` WHERE `webshopId` IN (SELECT `id` FROM `webshops` WHERE `organizationId` = ?)',
            [organizationId],
        );
        await Database.delete('DELETE FROM `webshop_discount_codes` WHERE `organizationId` = ?', [
            organizationId,
        ]);

        for await (const webshop of Webshop.select()
            .where('organizationId', organizationId)
            .all()) {
            webshop.privateMeta.notificationEmails = [];
            await webshop.save();
        }
    }

    private static async anonymizePayments(organizationId: string) {
        // The transfer description can contain names and email addresses
        await Database.update(
            'UPDATE `payments` SET `customer` = NULL, `iban` = NULL, `ibanName` = NULL, `transferDescription` = NULL, `payingUserId` = NULL, `adminUserId` = NULL WHERE `organizationId` = ?',
            [organizationId],
        );

        // Payments of the organization to us: only keep the company we invoiced
        for await (const payment of Payment.select()
            .where('payingOrganizationId', organizationId)
            .all()) {
            if (!payment.customer) {
                continue;
            }
            payment.customer.firstName = null;
            payment.customer.lastName = null;
            payment.customer.email = null;
            payment.customer.phone = null;
            await payment.save();
        }

        // Our invoices to the organization are kept as they were issued, including the contact person on them.
        // The device of the administrator who ordered is not part of the invoice.
        await Database.update(
            'UPDATE `invoices` SET `ipAddress` = NULL, `userAgent` = NULL WHERE `payingOrganizationId` = ?',
            [organizationId],
        );
        for await (const legacyInvoice of STInvoice.select()
            .where('payingOrganizationId', organizationId)
            .all()) {
            legacyInvoice.meta.ipAddress = null;
            legacyInvoice.meta.userAgent = null;
            await legacyInvoice.save();
        }

        // The name contains the name of the member for registrations, and is free text for custom items
        await Database.update(
            "UPDATE `balance_items` SET `name` = '', `description` = '', `relations` = JSON_REMOVE(`relations`, ?) WHERE `organizationId` = ?",
            ['$.value.' + BalanceItemRelationType.Member, organizationId],
        );
        await Database.delete(
            'DELETE FROM `cached_outstanding_balances` WHERE `organizationId` = ?',
            [organizationId],
        );

        // Payments still refer to the account, but its details (company, bank account) are no longer needed
        for await (const account of StripeAccount.select()
            .where('organizationId', organizationId)
            .all()) {
            account.meta = StripeMetaData.create({ type: account.meta.type });
            await account.save();
        }
    }

    /**
     * Deletes the invoices the organization created for its own customers.
     * Our invoices to the organization belong to us and are kept.
     */
    private static async deleteInvoices(organizationId: string) {
        await Database.update(
            'UPDATE `payments` SET `invoiceId` = NULL WHERE `invoiceId` IN (SELECT `id` FROM `invoices` WHERE `organizationId` = ?)',
            [organizationId],
        );
        await Database.delete('DELETE FROM `invoices` WHERE `organizationId` = ?', [
            organizationId,
        ]);
    }

    private static async deleteOtherData(organizationId: string) {
        for (const table of [
            'event_notifications',
            'notifications',
            'mailchimp_syncs',
            'mailchimp_credentials',
            'mollie_tokens',
            'uitpas_client_credentials',
            'impersonation_tokens',
            'email_verification_codes',
            'audit_logs',
        ]) {
            await Database.delete('DELETE FROM `' + table + '` WHERE `organizationId` = ?', [
                organizationId,
            ]);
        }
        MollieToken.knownTokens.delete(organizationId);
    }
}
