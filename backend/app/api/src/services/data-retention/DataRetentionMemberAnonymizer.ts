import type { MemberWithUsers } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItem,
    EmailRecipient,
    Member,
    MergedMember,
    Registration,
} from '@stamhoofd/models';
import { Notification } from '@stamhoofd/models/models/Notification.js';
import { SQL, SQLJsonContains } from '@stamhoofd/node-sql';
import type { AuditLogReplacement } from '@stamhoofd/structures';
import {
    AuditLogReplacementType,
    BalanceItemRelation,
    BalanceItemRelationType,
    MemberDetails,
    TranslatedString,
} from '@stamhoofd/structures';

import { MemberUserSyncer } from '../../helpers/MemberUserSyncer.js';
import { AuditLogService } from '../AuditLogService.js';
import { BalanceItemService } from '../BalanceItemService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { keepBirthYear, keepPostalCode } from './DataRetentionMemberFields.js';

/**
 * Audit log replacements of these types never hold personal data of the member, so they keep their value.
 * Every other value is emptied, so a type added later is emptied by default.
 */
const KEPT_REPLACEMENT_TYPES = new Set<AuditLogReplacementType>([
    AuditLogReplacementType.Key,
    AuditLogReplacementType.Uuid,
    AuditLogReplacementType.Color,
    AuditLogReplacementType.Enum,
    AuditLogReplacementType.User,
    AuditLogReplacementType.Organization,
    AuditLogReplacementType.Group,
    AuditLogReplacementType.Event,
    AuditLogReplacementType.RegistrationPeriod,
    AuditLogReplacementType.Webshop,
    AuditLogReplacementType.PlatformMembershipType,
    AuditLogReplacementType.MemberResponsibility,
    AuditLogReplacementType.DocumentTemplate,
    AuditLogReplacementType.EmailTemplate,
]);

function getAnonymousName() {
    return $t('Geanonimiseerd lid');
}

/**
 * Removes the personal data of a member, and keeps the row so registrations, memberships and balance items stay linked
 * and the numbers stay right. Only the postal code and the birth year are kept (and the tracking year, which is also only a year).
 * Documents are not changed: they follow their own term.
 * Uploaded files are not deleted here: once nothing refers to them anymore, UploadedFileService deletes them.
 *
 * Can run again on a member that was (partly) anonymized: every step only clears what is still there.
 */
export class DataRetentionMemberAnonymizer {
    static async anonymize(memberId: string): Promise<void> {
        const member = await Member.getByIdWithUsers(memberId);
        if (!member) {
            return;
        }

        // Logged first: a restored backup, or a failure halfway, anonymizes the member again the next night
        await DeletionLogService.add('anonymized-member', member.id);

        const registrations = await Registration.select().where('memberId', member.id).fetch();
        const mergedMembers = await MergedMember.select().where('mergedToId', member.id).fetch();

        // Saving would otherwise log every removed value
        await AuditLogService.disable(async () => {
            // Before clearing the details: unlinking compares the name of the account with the name of the member
            await this.unlinkUsers(member);

            for (const registration of registrations) {
                if (registration.recordAnswers.size > 0) {
                    registration.recordAnswers = new Map();
                    await registration.save();
                }
            }

            for (const merged of mergedMembers) {
                await merged.delete();
            }

            await this.anonymizeEmailRecipients(member.id);
            await this.anonymizeNotifications(member.id);
            // Before the balance items: their logs are found through the link with the member, which is then removed
            await this.anonymizeAuditLogs(member.id);
            await this.anonymizeBalanceItems(member.id);

            member.details = MemberDetails.create({
                firstName: '',
                lastName: '',
                birthDay: keepBirthYear(member.details.birthDay),
                trackingYear: member.details.trackingYear,
                address: keepPostalCode(member.details.address),
            });
            member.anonymizedAt = member.anonymizedAt ?? new Date();
            await member.save();
        });
    }

    /**
     * Accounts are never deleted here: an account falls under its own term.
     * Unlinks a copy of the list, because unlinking removes the account from member.users.
     */
    private static async unlinkUsers(member: MemberWithUsers) {
        for (const user of [...member.users]) {
            await MemberUserSyncer.unlinkUser(user, member);
            await user.save();
        }
    }

    private static async anonymizeEmailRecipients(memberId: string) {
        const recipients = await EmailRecipient.select().where('memberId', memberId).fetch();
        for (const recipient of recipients) {
            recipient.firstName = null;
            recipient.lastName = null;
            recipient.email = null;
            recipient.replacements = [];
            await recipient.save();
        }
    }

    /**
     * Amounts, VAT and status stay the same, and the item still tells what was paid for. It loses the name of the
     * member and its link to the member and the registration: from a payment you no longer find out what else this
     * person was registered for. The balance does not change, because a member with an open balance is never anonymized.
     */
    private static async anonymizeBalanceItems(memberId: string) {
        const balanceItems = await BalanceItem.select().where('memberId', memberId).fetch();
        for (const item of balanceItems) {
            if (item.relations.has(BalanceItemRelationType.Member)) {
                item.relations = new Map(item.relations);
                item.relations.set(
                    BalanceItemRelationType.Member,
                    BalanceItemRelation.create({
                        id: '',
                        name: new TranslatedString(getAnonymousName()),
                    }),
                );
            }
            item.memberId = null;
            // The cached balance of the registration is not updated: that would also recalculate its documents
            item.registrationId = null;
            await item.save();
        }

        for (const organizationId of new Set(balanceItems.map((item) => item.organizationId))) {
            BalanceItemService.scheduleMemberUpdate(organizationId, memberId);
        }
    }

    /**
     * App notifications list the names of the members they are about.
     */
    private static async anonymizeNotifications(memberId: string) {
        const notifications = await Notification.select()
            .where(
                new SQLJsonContains(
                    SQL.column('groupResources'),
                    SQL.scalar(JSON.stringify({ id: memberId })),
                    SQL.scalar('$.value'),
                ),
            )
            .fetch();

        for (const notification of notifications) {
            notification.groupResources = notification.groupResources.map((resource) => {
                if (resource.id !== memberId) {
                    return resource;
                }
                const anonymized = resource.clone();
                anonymized.name = getAnonymousName();
                return anonymized;
            });
            await notification.save();
        }
    }

    /**
     * Logs about the member keep what happened, but lose the values: the changes, the description and personal replacements.
     * Only logs with the member or one of its balance items as their object: the replacements in other logs are not indexed.
     * Logs about a balance item hold the name of the member as the payer.
     */
    private static async anonymizeAuditLogs(memberId: string) {
        const balanceItemIds = (
            await BalanceItem.select('id').where('memberId', memberId).fetch()
        ).map((item) => item.id);
        await this.anonymizeAuditLogsOf([memberId, ...balanceItemIds]);
    }

    /**
     * Logs with one of these objects keep what happened, but lose the values: the changes, the description and personal replacements.
     */
    static async anonymizeAuditLogsOf(objectIds: string[]) {
        if (objectIds.length === 0) {
            return;
        }
        const logs = await AuditLog.select().where('objectId', objectIds).fetch();
        for (const log of logs) {
            log.patchList = [];
            log.description = '';
            for (const replacement of log.replacements.values()) {
                this.anonymizeReplacement(replacement);
            }
            await log.save();
        }
    }

    private static anonymizeReplacement(replacement: AuditLogReplacement) {
        for (const value of replacement.values) {
            this.anonymizeReplacement(value);
        }
        if (replacement.type === AuditLogReplacementType.Member) {
            replacement.value = getAnonymousName();
            return;
        }
        if (!replacement.type || !KEPT_REPLACEMENT_TYPES.has(replacement.type)) {
            replacement.value = '';
            replacement.description = '';
        }
    }
}
