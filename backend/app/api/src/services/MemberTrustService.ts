import type { MemberWithUsersRegistrationsAndGroups } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemPayment,
    Member,
    Organization,
    Payment,
    RegistrationPeriod,
} from '@stamhoofd/models';
import { MemberTrust } from '@stamhoofd/models/models/MemberTrust.js';
import { SQL } from '@stamhoofd/node-sql';
import { GroupType, OFFLINE_PAYMENT_METHODS, PaymentStatus } from '@stamhoofd/structures';
import {
    MemberTrustDetails,
    memberTrustMinimumPayment,
    MemberTrustReason,
    MemberTrustStatus,
} from '@stamhoofd/structures/attendance/MemberTrust.js';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

type Members = MemberWithUsersRegistrationsAndGroups[];

/**
 * Everyone can register online, so a new member has to be trusted before they see the names and pictures of other
 * (often minor) members. A member who is registered now is trusted by an organization when:
 * - it stored that: an administrator registered or confirmed them, or they were a member before this existed
 * - or they are registered for at least a month, counted again after an administrator unsubscribed them
 * - or they paid more than 5 euro online for a registration, since an administrator unsubscribed them
 *
 * When an administrator declined a member, only an administrator can trust them again. Always per organization:
 * otherwise someone could create an own organization, confirm themselves there and look inside another one.
 */
export class MemberTrustService {
    private static getActiveRegistrations(member: Members[number], organizationId: string) {
        return member.registrations.filter(
            (r) =>
                r.organizationId === organizationId &&
                r.registeredAt !== null &&
                r.deactivatedAt === null &&
                r.group.type === GroupType.Membership &&
                r.group.deletedAt === null,
        );
    }

    /**
     * Who left, or did not register again for a new period, is a stranger again. The period the organization uses can have
     * ended already, when it did not start a new one yet.
     */
    private static async getCurrentMembers(members: Members, organizationId: string, now: Date) {
        const periodIds = members.flatMap((m) =>
            this.getActiveRegistrations(m, organizationId).map((r) => r.periodId),
        );
        if (periodIds.length === 0) {
            return [];
        }
        const organization = await Organization.getByID(organizationId);
        const periods = (
            await RegistrationPeriod.select().where('id', Formatter.uniqueArray(periodIds)).fetch()
        ).filter((p) => p.endDate >= now || p.id === organization?.periodId);
        return members.filter((m) =>
            this.getActiveRegistrations(m, organizationId).some((r) =>
                periods.some((p) => p.id === r.periodId),
            ),
        );
    }

    /**
     * The ids of the members the organization trusts
     */
    static async getTrusted(
        allMembers: Members,
        organizationId: string,
        now = new Date(),
    ): Promise<Set<string>> {
        const trusted = new Set<string>();
        const members = await this.getCurrentMembers(allMembers, organizationId, now);
        if (members.length === 0) {
            return trusted;
        }

        const rows = await MemberTrust.select()
            .where('organizationId', organizationId)
            .where(
                'memberId',
                members.map((m) => m.id),
            )
            .fetch();
        const monthAgo = Formatter.luxon(now).minus({ months: 1 }).toJSDate();
        const registrationIds = new Map<string, string>();
        /** Only payments after this date count, by registration id */
        const paidAfter = new Map<string, Date>();

        for (const member of members) {
            const row = rows.find((r) => r.memberId === member.id);
            if (row && row.status !== MemberTrustStatus.Unsubscribed) {
                if (row.status === MemberTrustStatus.Trusted) {
                    trusted.add(member.id);
                }
                continue;
            }

            const registrations = this.getActiveRegistrations(member, organizationId);
            // Someone who registers again soon keeps the date of the first registration
            const isRecent = row !== undefined && row.changedAt > monthAgo;
            if (!isRecent && registrations.some((r) => r.registeredAt! <= monthAgo)) {
                trusted.add(member.id);
                continue;
            }
            for (const registration of registrations) {
                registrationIds.set(registration.id, member.id);
                if (row) {
                    paidAfter.set(registration.id, row.changedAt);
                }
            }
        }

        for (const registrationId of await this.getPaidOnline(
            [...registrationIds.keys()],
            organizationId,
            paidAfter,
        )) {
            trusted.add(registrationIds.get(registrationId)!);
        }

        return trusted;
    }

    /**
     * The registrations for which more than 5 euro was paid online in one payment
     */
    private static async getPaidOnline(
        registrationIds: string[],
        organizationId: string,
        paidAfter: Map<string, Date>,
    ): Promise<string[]> {
        if (registrationIds.length === 0) {
            return [];
        }

        const balanceItems = await BalanceItem.select()
            .where('registrationId', registrationIds)
            .where('organizationId', organizationId)
            .fetch();
        if (balanceItems.length === 0) {
            return [];
        }

        const balanceItemPayments = await BalanceItemPayment.select()
            .where(
                'balanceItemId',
                balanceItems.map((b) => b.id),
            )
            .fetch();
        if (balanceItemPayments.length === 0) {
            return [];
        }

        const payments = await Payment.select()
            .where('id', Formatter.uniqueArray(balanceItemPayments.map((b) => b.paymentId)))
            .where('organizationId', organizationId)
            .where('status', PaymentStatus.Succeeded)
            .whereNot('method', OFFLINE_PAYMENT_METHODS)
            // Another organization that pays says nothing about the member
            .where('payingOrganizationId', null)
            .fetch();

        const paid = new Set<string>();
        for (const payment of payments) {
            const totals = new Map<string, number>();
            for (const { balanceItemId, price } of balanceItemPayments.filter(
                (b) => b.paymentId === payment.id,
            )) {
                const id = balanceItems.find((b) => b.id === balanceItemId)!.registrationId!;
                totals.set(id, (totals.get(id) ?? 0) + price);
            }
            for (const [id, price] of totals) {
                const after = paidAfter.get(id);
                const isOld = after && (!payment.paidAt || payment.paidAt <= after);
                if (price > memberTrustMinimumPayment && !isOld) {
                    paid.add(id);
                }
            }
        }
        return [...paid];
    }

    static async getDetails(
        member: Members[number],
        organizationId: string,
    ): Promise<MemberTrustDetails> {
        const row = await MemberTrust.select()
            .where('organizationId', organizationId)
            .where('memberId', member.id)
            .first(false);
        const current = await this.getCurrentMembers([member], organizationId, new Date());
        const registeredAt = current
            .flatMap((m) => this.getActiveRegistrations(m, organizationId))
            .map((r) => r.registeredAt!)
            .sort((a, b) => a.getTime() - b.getTime())[0];

        return MemberTrustDetails.create({
            status:
                row && row.status !== MemberTrustStatus.Unsubscribed
                    ? row.status
                    : (await this.getTrusted([member], organizationId)).has(member.id)
                      ? MemberTrustStatus.Trusted
                      : null,
            registeredAt: registeredAt ?? null,
            email: member.users.find((u) => u.hasAccount())?.email ?? null,
        });
    }

    /**
     * An administrator registered these members. Keeps an earlier decision.
     */
    static async onRegisteredByAdmin(memberIds: string[], organizationId: string, userId: string) {
        await this.store(memberIds, {
            organizationId,
            userId,
            status: MemberTrustStatus.Trusted,
            reason: MemberTrustReason.RegisteredByAdmin,
            overwrite: false,
        });
    }

    /**
     * An administrator unsubscribed these members. Keeps an earlier decision, and does nothing for who is still registered
     * in another group.
     */
    static async onUnsubscribedByAdmin(
        memberIds: string[],
        organizationId: string,
        userId: string,
    ) {
        const members = await Member.getBlobByIds(...Formatter.uniqueArray(memberIds));
        await this.store(
            members
                .filter((m) => this.getActiveRegistrations(m, organizationId).length === 0)
                .map((m) => m.id),
            {
                organizationId,
                userId,
                status: MemberTrustStatus.Unsubscribed,
                reason: MemberTrustReason.Admin,
                overwrite: false,
            },
        );
    }

    static async decide(
        memberId: string,
        {
            organizationId,
            userId,
            trusted,
        }: { organizationId: string; userId: string; trusted: boolean },
    ) {
        await this.store([memberId], {
            organizationId,
            userId,
            status: trusted ? MemberTrustStatus.Trusted : MemberTrustStatus.Declined,
            reason: MemberTrustReason.Admin,
            overwrite: true,
        });
    }

    private static async store(
        memberIds: string[],
        {
            organizationId,
            userId,
            status,
            reason,
            overwrite,
        }: {
            organizationId: string;
            userId: string;
            status: MemberTrustStatus;
            reason: MemberTrustReason;
            overwrite: boolean;
        },
    ) {
        if (memberIds.length === 0) {
            return;
        }
        if (!overwrite) {
            // Being unsubscribed is no decision
            await SQL.delete()
                .from(SQL.table(MemberTrust.table))
                .where(SQL.column('organizationId'), organizationId)
                .where(SQL.column('memberId'), memberIds)
                .where(SQL.column('status'), MemberTrustStatus.Unsubscribed);
        }

        const now = new Date();
        now.setMilliseconds(0);
        // MySQL needs at least one assignment, also when nothing should change
        const updated: string[] = overwrite
            ? ['status', 'reason', 'changedAt', 'changedBy', 'updatedAt']
            : ['memberId'];

        await SQL.insert(MemberTrust.table)
            .columns(
                'id',
                'memberId',
                'organizationId',
                'status',
                'reason',
                'changedAt',
                'changedBy',
                'createdAt',
                'updatedAt',
            )
            .values(
                ...Formatter.uniqueArray(memberIds).map((memberId) => [
                    uuidv4(),
                    memberId,
                    organizationId,
                    status,
                    reason,
                    now,
                    userId,
                    now,
                    now,
                ]),
            )
            .as('v')
            .onDuplicateKeyUpdate(
                ...updated.map((column) => SQL.assignment(column, SQL.column('v', column))),
            )
            .insert();
    }

    /**
     * Run before `other` is deleted. A decision of an administrator to not trust one of both wins.
     */
    static async merge(baseId: string, otherId: string) {
        const rows = await MemberTrust.select().where('memberId', [baseId, otherId]).fetch();
        for (const row of rows.filter((r) => r.memberId === otherId)) {
            const existing = rows.find(
                (r) => r.memberId === baseId && r.organizationId === row.organizationId,
            );
            if (!existing) {
                row.memberId = baseId;
                await row.save();
                continue;
            }
            if (
                existing.status === MemberTrustStatus.Unsubscribed ||
                row.status === MemberTrustStatus.Declined
            ) {
                existing.status = row.status;
                existing.reason = row.reason;
                existing.changedAt = row.changedAt;
                existing.changedBy = row.changedBy;
                await existing.save();
            }
            await row.delete();
        }
    }
}
