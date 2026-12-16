import type { MemberWithUsers } from '@stamhoofd/models';
import {
    AuditLog,
    BalanceItem,
    Document,
    EmailRecipient,
    Member,
    MemberPlatformMembership,
    MemberResponsibilityRecord,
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
import { GroupService } from '../GroupService.js';
import { RegistrationService } from '../RegistrationService.js';
import { keepBirthYear, keepPostalCode } from './DataRetentionMemberFields.js';
import { DataRetentionRegistrationAnonymizer } from './DataRetentionRegistrationAnonymizer.js';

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
 * Removes the personal data of a member. Only the postal code and the birth year are kept (and the tracking year, which
 * is also only a year), so the numbers stay right.
 *
 * Each registration then gets its own anonymized member, so it still counts in its group, but no longer tells what else
 * the same person was registered for. Documents go with their registration, platform memberships with a registration in
 * the same period (or to their own anonymized member), and responsibilities are deleted. The member itself is deleted
 * afterwards. A member without registrations stays one anonymized member. Registrations that were never completed are
 * deleted.
 *
 * Documents are not changed: they follow their own term.
 * Uploaded files are not deleted here: once nothing refers to them anymore, UploadedFileService deletes them.
 *
 * Can run again on a member that was (partly) anonymized: every step only clears or moves what is still there.
 */
export class DataRetentionMemberAnonymizer {
    /**
     * @param options.keepRegistrations leaves the registrations on the member, for DataRetentionMemberDeleter, which deletes them
     */
    static async anonymize(memberId: string, options: { keepRegistrations?: boolean } = {}): Promise<void> {
        const member = await Member.getByIdWithUsers(memberId);
        if (!member) {
            return;
        }

        // Logged first: a restored backup, or a failure halfway, anonymizes the member again the next night
        await DeletionLogService.add('anonymized-member', member.id);

        const registrations = await Registration.select()
            .where('memberId', member.id)
            .orderBy('createdAt')
            .fetch();
        const mergedMembers = await MergedMember.select().where('mergedToId', member.id).fetch();

        // A registration that was never completed counts in no group, so it is deleted instead of moved
        const completed = registrations.filter((registration) => registration.registeredAt !== null);
        const incomplete = registrations.filter((registration) => registration.registeredAt === null);

        // An anonymized member with one registration is already on its own
        const split =
            !options.keepRegistrations &&
            (completed.length > 1 || (completed.length === 1 && !member.anonymizedAt));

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
            await this.anonymizeBalanceItems(member.id, member.details.name);
            await MemberResponsibilityRecord.delete().where('memberId', member.id);

            member.details = MemberDetails.create({
                firstName: '',
                lastName: '',
                birthDay: keepBirthYear(member.details.birthDay),
                trackingYear: member.details.trackingYear,
                address: keepPostalCode(member.details.address),
            });
            await member.save();

            if (!options.keepRegistrations) {
                for (const registration of incomplete) {
                    // Frees the stock that the registration reserved
                    await RegistrationService.deleteForDeletedMember(registration.id);
                }
            }

            if (split) {
                // Deletes the member at the end
                await this.splitPerRegistration(member, completed);
                return;
            }

            // Last: the planner and the replay skip anonymized members, so a failure before this point is retried
            member.anonymizedAt = member.anonymizedAt ?? new Date();
            await member.save();
        });

        if (!options.keepRegistrations) {
            for (const groupId of new Set(incomplete.map((registration) => registration.groupId))) {
                await GroupService.updateOccupancy(groupId);
            }
        }
    }

    private static async splitPerRegistration(member: Member, registrations: Registration[]) {
        const anonymizedMembers: Member[] = [];
        const byPeriod = new Map<string, Member>();

        for (const registration of registrations) {
            const anonymizedMember = await DataRetentionRegistrationAnonymizer.createAnonymizedMember(
                member,
                registration,
            );
            await DataRetentionRegistrationAnonymizer.moveRegistration(registration, anonymizedMember);
            anonymizedMembers.push(anonymizedMember);
            if (!byPeriod.has(registration.periodId)) {
                byPeriod.set(registration.periodId, anonymizedMember);
            }
        }

        // Documents without a registration of the member
        await Document.update()
            .set('memberId', anonymizedMembers[0].id)
            .where('memberId', member.id)
            .update();

        const memberships = await MemberPlatformMembership.select().where('memberId', member.id).fetch();
        for (const membership of memberships) {
            let anonymizedMember = byPeriod.get(membership.periodId);
            if (!anonymizedMember) {
                anonymizedMember = await DataRetentionRegistrationAnonymizer.createAnonymizedMember(member, null);
                byPeriod.set(membership.periodId, anonymizedMember);
            }
            membership.memberId = anonymizedMember.id;
            await membership.save();
        }

        // Its logs would still tell which groups the registrations belonged to
        await AuditLog.delete().where('objectId', member.id);

        // Invitations are deleted by the database
        await member.delete();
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
     * member (in its relations, name and description) and its link to the member and the registration: from a payment
     * you no longer find out what else this person was registered for. The balance does not change, because a member
     * with an open balance is never anonymized.
     */
    private static async anonymizeBalanceItems(memberId: string, memberName: string) {
        const balanceItems = await BalanceItem.select().where('memberId', memberId).fetch();
        for (const item of balanceItems) {
            // The name of a registration is '<member> bij <group>'
            if (memberName.trim()) {
                item.name = item.name.replaceAll(memberName, getAnonymousName());
                item.description = item.description?.replaceAll(memberName, getAnonymousName()) ?? null;
            }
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
