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
     * ended already, when it did not start a new one yet. A registration of an ended period stays active.
     *
     * @returns the current registrations by member id, without the members who have none, and the end of every period
     */
    private static async getCurrentRegistrations(
        members: Members,
        organizationId: string,
        now = new Date(),
    ) {
        const current = new Map<string, Members[number]['registrations']>();
        const periodEnds = new Map<string, Date>();
        const periodIds = members.flatMap((m) =>
            this.getActiveRegistrations(m, organizationId).map((r) => r.periodId),
        );
        if (periodIds.length === 0) {
            return { current, periodEnds };
        }
        const organization = await Organization.getByID(organizationId);
        for (const period of await RegistrationPeriod.select()
            .where('id', Formatter.uniqueArray(periodIds))
            .fetch()) {
            periodEnds.set(period.id, period.endDate);
        }
        for (const member of members) {
            const registrations = this.getActiveRegistrations(member, organizationId).filter(
                (r) => r.periodId === organization?.periodId || periodEnds.get(r.periodId)! >= now,
            );
            if (registrations.length > 0) {
                current.set(member.id, registrations);
            }
        }
        return { current, periodEnds };
    }

    /** The same as getTrusted, for members that are not loaded */
    static async getTrustedIds(memberIds: string[], organizationId: string): Promise<string[]> {
        if (memberIds.length === 0) {
            return [];
        }
        const members = await Member.getBlobByIds(...Formatter.uniqueArray(memberIds));
        return [...(await this.getTrusted(members, organizationId))];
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
        const { current, periodEnds } = await this.getCurrentRegistrations(
            allMembers,
            organizationId,
            now,
        );
        const members = allMembers.filter((m) => current.has(m.id));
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

            // Earlier periods also count, except those that already ended when an administrator unsubscribed the member.
            // In the other ones, the member can only be registered because they registered again.
            const registrations = this.getActiveRegistrations(member, organizationId).filter(
                (r) =>
                    !row ||
                    current.get(member.id)!.includes(r) ||
                    periodEnds.get(r.periodId)! >= row.changedAt,
            );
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
        const { current } = await this.getCurrentRegistrations([member], organizationId);
        const registeredAt = (
            current.size ? this.getActiveRegistrations(member, organizationId) : []
        )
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
     * An administrator moved these members, who were trusted before. The new registration has another date and no
     * payment, so without this they would be new members again.
     */
    static async onMovedByAdmin(memberIds: string[], organizationId: string, userId: string) {
        await this.store(memberIds, {
            organizationId,
            userId,
            status: MemberTrustStatus.Trusted,
            reason: MemberTrustReason.Existing,
            overwrite: false,
        });
    }

    /**
     * An administrator unsubscribed these members. Keeps an earlier decision, and does nothing for who is still registered
     * in another group now.
     */
    static async onUnsubscribedByAdmin(
        memberIds: string[],
        organizationId: string,
        userId: string,
    ) {
        const members = await Member.getBlobByIds(...Formatter.uniqueArray(memberIds));
        const { current } = await this.getCurrentRegistrations(members, organizationId);
        await this.store(
            members.filter((m) => !current.has(m.id)).map((m) => m.id),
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
            // Being unsubscribed, or being a member already, is no decision
            await SQL.delete()
                .from(SQL.table(MemberTrust.table))
                .where(SQL.column('organizationId'), organizationId)
                .where(SQL.column('memberId'), memberIds)
                .where(
                    SQL.where(SQL.column('status'), MemberTrustStatus.Unsubscribed).or(
                        SQL.column('reason'),
                        MemberTrustReason.Existing,
                    ),
                );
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
     * Run before the registrations are merged. A decision of an administrator to not trust one of both wins, but being
     * unsubscribed only counts when the other one is no member either.
     */
    static async merge(baseId: string, otherId: string) {
        const rows = await MemberTrust.select().where('memberId', [baseId, otherId]).fetch();
        if (rows.length === 0) {
            return;
        }
        const members = await Member.getBlobByIds(baseId, otherId);
        for (const organizationId of Formatter.uniqueArray(rows.map((r) => r.organizationId))) {
            const { current } = await this.getCurrentRegistrations(members, organizationId);
            const find = (id: string) =>
                rows.find((r) => r.memberId === id && r.organizationId === organizationId);
            const base = find(baseId);
            const other = find(otherId);
            if (!base || !other) {
                const row = (base ?? other)!;
                if (
                    row.status === MemberTrustStatus.Unsubscribed &&
                    current.has(base ? otherId : baseId)
                ) {
                    // Only the double was unsubscribed
                    await row.delete();
                } else if (other) {
                    other.memberId = baseId;
                    await other.save();
                }
                continue;
            }
            const { Unsubscribed, Declined } = MemberTrustStatus;
            let usesOther = base.status === Unsubscribed || other.status === Declined;
            if (base.status === Unsubscribed && other.status === Unsubscribed) {
                usesOther =
                    current.has(baseId) === current.has(otherId)
                        ? other.changedAt > base.changedAt
                        : current.has(otherId);
            }
            if (usesOther) {
                base.status = other.status;
                base.reason = other.reason;
                base.changedAt = other.changedAt;
                base.changedBy = other.changedBy;
                await base.save();
            }
            await other.delete();
        }
    }
}
