import {
    AuditLog,
    BalanceItem,
    Document,
    Group,
    Member,
    Registration,
    RegistrationPeriod,
} from '@stamhoofd/models';
import { SQL, SQLWhereSign } from '@stamhoofd/node-sql';
import { AuditLogType } from '@stamhoofd/structures';

import { AuditLogService } from '../AuditLogService.js';
import type { DeletionLogBatch } from '../DeletionLogService.js';
import { DeletionLogService } from '../DeletionLogService.js';
import { anonymizeAuditLogsOf } from './DataRetentionAuditLogAnonymizer.js';
import { getAnonymizedDetails } from './DataRetentionMemberFields.js';

/**
 * Gives a registration its own anonymized member, so the registration still counts in the numbers of its group,
 * but no longer tells what else the same person was registered for.
 */
export class DataRetentionRegistrationAnonymizer {
    /**
     * Used when the term of the registration passed: the member itself can still be active.
     * The answers of the registration are erased, and its documents go with it.
     */
    static async anonymize(
        registrationId: string,
        { log }: { log?: DeletionLogBatch } = {},
    ): Promise<void> {
        const entry = { type: 'anonymized-registration', id: registrationId } as const;
        const registration = await Registration.getByID(registrationId);
        if (!registration) {
            return;
        }
        const member = await Member.getByID(registration.memberId);
        if (!member) {
            return;
        }

        if (await this.isAlreadyOnItsOwn(registration, member)) {
            // Not logged again when there is nothing to move, which would keep the entry in the log forever
            await log?.remove([entry]);
            await AuditLogService.disable(() => this.eraseAnswers(registration));
            return;
        }

        // Logged first: a restored backup, or a failure halfway, moves the registration again the next night
        await DeletionLogService.addToBatch([entry], log);

        await AuditLogService.disable(async () => {
            if (registration.registeredAt) {
                await rememberRegistrationEndDate(registration);
            }

            const anonymizedMember = await this.createAnonymizedMember(member, registration);
            await this.moveRegistration(registration, anonymizedMember);
            await this.moveAuditLogs(member, registration, anonymizedMember);
        });
    }

    /**
     * The lines about registering for the group of the registration would otherwise still tell that this member was
     * registered there. They go with the registration, without the name. A second registration of the member for the
     * same group can not be told apart, so its lines move too.
     */
    private static async moveAuditLogs(
        member: Member,
        registration: Registration,
        anonymizedMember: Member,
    ) {
        const logs = await AuditLog.select()
            .where('objectId', member.id)
            .where('type', [AuditLogType.MemberRegistered, AuditLogType.MemberUnregistered])
            .fetch();
        const moved = logs.filter((log) => log.replacements.get('g')?.id === registration.groupId);
        if (moved.length === 0) {
            return;
        }
        await AuditLog.update()
            .set('objectId', anonymizedMember.id)
            .where(
                'id',
                moved.map((log) => log.id),
            )
            .update();
        await anonymizeAuditLogsOf([anonymizedMember.id]);
    }

    /**
     * A member with only the birth year and the postal code of the source, so the age and the region still count in the
     * numbers.
     */
    static async createAnonymizedMember(
        source: Member,
        registration: Registration | null,
    ): Promise<Member> {
        const member = new Member();
        member.tenantId = source.tenantId;
        member.organizationId = source.organizationId;
        member.details = getAnonymizedDetails(source.details);
        member.anonymizedAt = new Date();
        if (registration) {
            member.createdAt = registration.createdAt;
            member.lastRegisteredAt = registration.registeredAt;
        }
        await member.save();
        return member;
    }

    /**
     * Moves the registration and its documents to the anonymized member, and erases its answers.
     * Balance items lose their link with the registration: otherwise a balance item of the source member would lead to
     * the anonymized member.
     */
    static async moveRegistration(registration: Registration, anonymizedMember: Member) {
        registration.memberId = anonymizedMember.id;
        registration.recordAnswers = new Map();
        await registration.save();

        await Document.update()
            .set('memberId', anonymizedMember.id)
            .where('registrationId', registration.id)
            .update();

        // The cached balance of the registration is not updated: that would also recalculate its documents
        await BalanceItem.update()
            .set('registrationId', null)
            .where('registrationId', registration.id)
            .update();
    }

    /**
     * An anonymized member with only this registration needs no new member. Only its answers can have come back.
     */
    private static async isAlreadyOnItsOwn(registration: Registration, member: Member) {
        if (!member.anonymizedAt) {
            return false;
        }
        return (await Registration.select().where('memberId', member.id).count()) === 1;
    }

    private static async eraseAnswers(registration: Registration) {
        if (registration.recordAnswers.size > 0) {
            registration.recordAnswers = new Map();
            await registration.save();
        }
    }
}

/**
 * The terms of the member start at the end of its last registration. Without this, moving or deleting old registrations
 * would make them start sooner, or even make the member look like it never registered.
 */
export async function rememberRegistrationEndDate(registration: Registration) {
    const endDate = await getRegistrationEndDate(registration);
    if (!endDate) {
        return;
    }
    await Member.update()
        .set('lastDeletedRegistrationEndAt', endDate)
        .where('id', registration.memberId)
        .where(
            SQL.where('lastDeletedRegistrationEndAt', null).or(
                'lastDeletedRegistrationEndAt',
                SQLWhereSign.Less,
                endDate,
            ),
        )
        .update();
}

/**
 * Same end date as DataRetentionFactsLoader uses: the deactivation date when that is earlier, and else the end of
 * the registration, the group or the period.
 */
async function getRegistrationEndDate(registration: Registration): Promise<Date | null> {
    const endDate =
        registration.endDate ??
        (await Group.getByID(registration.groupId))?.settings.endDate ??
        (await RegistrationPeriod.getByID(registration.periodId))?.endDate ??
        null;
    if (!endDate) {
        return null;
    }
    return registration.deactivatedAt && registration.deactivatedAt < endDate
        ? registration.deactivatedAt
        : endDate;
}
