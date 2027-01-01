import type { MemberWithUsersRegistrationsAndGroups } from '@stamhoofd/models';
import { Group, Member, Organization, Registration, RegistrationPeriod } from '@stamhoofd/models';
import { MemberTrust } from '@stamhoofd/models/models/MemberTrust.js';
import { SQL } from '@stamhoofd/node-sql';
import { GroupType } from '@stamhoofd/structures';
import {
    MemberTrustDetails,
    MemberTrustReason,
    MemberTrustStatus,
} from '@stamhoofd/structures/attendance/MemberTrust.js';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';

type Members = MemberWithUsersRegistrationsAndGroups[];

const trustedAfterMonths = 3;
/** The last time a member was registered without interruption, in milliseconds. Zero without a registration. */
type RegistrationHistory = {
    start: number;
    end: number;
    /** An administrator ended it */
    isUnsubscribed: boolean;
    /** Registered for three months without interruption, now or an earlier time that still counts */
    isLongRegistered: boolean;
};

/** Between two registrations, for example when a member moves to another group */
const maximumGap = 24 * 60 * 60 * 1000;

/**
 * Everyone can register online, so a new member has to be trusted before they see the names and pictures of other
 * (often minor) members. A member who is registered now is trusted by an organization when:
 * - it stored that: an administrator registered or confirmed them, or they were a member before this existed
 * - or they were once registered for at least three months without interruption, also in an earlier period. That starts
 *   again when an administrator unsubscribes them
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
     * @returns the ids of the members with a current registration
     */
    static async getCurrentMembers(
        members: Members,
        organizationId: string,
        now = new Date(),
    ): Promise<Set<string>> {
        const getPeriodIds = (member: Members[number]) =>
            this.getActiveRegistrations(member, organizationId).map((r) => r.periodId);
        const periodEnds = await this.getPeriodEnds(
            members.flatMap(getPeriodIds),
            organizationId,
            now,
        );
        return new Set(
            members
                .filter((m) => getPeriodIds(m).some((id) => periodEnds.get(id)! >= now))
                .map((m) => m.id),
        );
    }

    /**
     * When registrations of these periods end, by period id. Not before now for the period the organization uses.
     */
    private static async getPeriodEnds(periodIds: string[], organizationId: string, now: Date) {
        const ends = new Map<string, Date>();
        if (periodIds.length === 0) {
            return ends;
        }
        const organization = await Organization.getByID(organizationId);
        for (const period of await RegistrationPeriod.select()
            .where('id', Formatter.uniqueArray(periodIds))
            .fetch()) {
            const isUsed = period.id === organization?.periodId && period.endDate < now;
            ends.set(period.id, isUsed ? now : period.endDate);
        }
        return ends;
    }

    /**
     * Whether members were once registered for three months without interruption, and since when they are registered. Also counts registrations that ended, and
     * those of groups that were deleted afterwards. Starts again when an administrator ended the last registration: a period
     * that ends, or a move to another group, doesn't do that.
     *
     * @param countFrom from when registrations count, by member id. All of them for a member who is not in it.
     */
    private static async getHistories(
        memberIds: string[],
        organizationId: string,
        now: Date,
        countFrom: Map<string, Date>,
    ): Promise<Map<string, RegistrationHistory>> {
        const histories = new Map<string, RegistrationHistory>();
        if (memberIds.length === 0) {
            return histories;
        }
        const registrations = await Registration.select()
            .where('memberId', memberIds)
            .where('organizationId', organizationId)
            .whereNot('registeredAt', null)
            .fetch();
        const groups = await Group.getByIDs(
            ...Formatter.uniqueArray(registrations.map((r) => r.groupId)),
        );
        const periodEnds = await this.getPeriodEnds(
            registrations.map((r) => r.periodId),
            organizationId,
            now,
        );

        const spans = registrations
            .map((registration) => {
                const group = groups.find((g) => g.id === registration.groupId);
                const ends = [
                    now,
                    periodEnds.get(registration.periodId),
                    registration.deactivatedAt,
                    group?.deletedAt,
                ].filter((date) => !!date);
                return {
                    memberId: registration.memberId,
                    isMembership: group?.type === GroupType.Membership,
                    // Someone who registers again keeps the date of the first registration
                    start: Math.max(
                        registration.registeredAt!.getTime(),
                        countFrom.get(registration.memberId)?.getTime() ?? 0,
                    ),
                    end: Math.min(...ends.map((date) => date.getTime())),
                    isUnsubscribed: registration.deactivatedAt !== null,
                };
            })
            .filter((span) => span.isMembership && span.end > span.start)
            .sort((a, b) => a.start - b.start);

        for (const memberId of memberIds) {
            let start = 0;
            let end = 0;
            let isUnsubscribed = false;
            let isLongRegistered = false;

            for (const span of spans.filter((s) => s.memberId === memberId)) {
                if (span.start > end + maximumGap) {
                    start = span.start;
                    if (isUnsubscribed) {
                        isLongRegistered = false;
                    }
                }
                if (span.end >= end) {
                    end = span.end;
                    isUnsubscribed = span.isUnsubscribed;
                }
                const longEnough = Formatter.luxon(new Date(end)).minus({
                    months: trustedAfterMonths,
                });
                if (start <= longEnough.toMillis()) {
                    isLongRegistered = true;
                }
            }
            histories.set(memberId, { start, end, isUnsubscribed, isLongRegistered });
        }
        return histories;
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
        const current = await this.getCurrentMembers(allMembers, organizationId, now);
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
        const undecided: string[] = [];
        const unsubscribedAt = new Map<string, Date>();

        for (const member of members) {
            const row = rows.find((r) => r.memberId === member.id);
            if (row?.status === MemberTrustStatus.Trusted) {
                trusted.add(member.id);
            } else if (!row) {
                undecided.push(member.id);
            } else if (row.status === MemberTrustStatus.Unsubscribed) {
                undecided.push(member.id);
                unsubscribedAt.set(member.id, row.changedAt);
            }
        }

        const histories = await this.getHistories(undecided, organizationId, now, unsubscribedAt);
        for (const [id, { isLongRegistered }] of histories) {
            if (isLongRegistered) {
                trusted.add(id);
            }
        }

        return trusted;
    }

    static async getDetails(
        member: Members[number],
        organizationId: string,
    ): Promise<MemberTrustDetails> {
        const row = await MemberTrust.select()
            .where('organizationId', organizationId)
            .where('memberId', member.id)
            .first(false);
        const current = await this.getCurrentMembers([member], organizationId);
        const registeredAt = (
            current.size ? this.getActiveRegistrations(member, organizationId) : []
        )
            // A registration that is used again keeps its first date
            .map((r) =>
                row?.status === MemberTrustStatus.Unsubscribed && row.changedAt > r.registeredAt!
                    ? row.changedAt
                    : r.registeredAt!,
            )
            .sort((a, b) => a.getTime() - b.getTime())[0];

        return MemberTrustDetails.create({
            status:
                row && row.status !== MemberTrustStatus.Unsubscribed
                    ? row.status
                    : (await this.getTrusted([member], organizationId)).has(member.id)
                      ? MemberTrustStatus.Trusted
                      : null,
            registeredAt: registeredAt ?? null,
            emails: member.users
                .filter((u) => u.hasAccount())
                .map((u) => u.email)
                .sort(),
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
     * in another group now.
     */
    static async onUnsubscribedByAdmin(
        memberIds: string[],
        organizationId: string,
        userId: string,
    ) {
        const members = await Member.getBlobByIds(...Formatter.uniqueArray(memberIds));
        const current = await this.getCurrentMembers(members, organizationId);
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

    /**
     * Run before a registration that ended is used again. It keeps the date of the first time, so the time the member was gone
     * would count too. From then on, only the time since they are registered again counts.
     */
    static async onRegisterAgain({
        memberId,
        organizationId,
        groupId,
        registeredAt,
        deactivatedAt,
    }: Pick<
        Registration,
        'memberId' | 'organizationId' | 'groupId' | 'registeredAt' | 'deactivatedAt'
    >) {
        const now = new Date();
        now.setMilliseconds(0);
        const wasGone = (end: number) => now.getTime() - end > maximumGap;
        if (!registeredAt || !deactivatedAt || !wasGone(deactivatedAt.getTime())) {
            return;
        }
        if ((await Group.getByID(groupId))?.type !== GroupType.Membership) {
            return;
        }
        let row = await MemberTrust.select()
            .where('organizationId', organizationId)
            .where('memberId', memberId)
            .first(false);
        if (row && row.status !== MemberTrustStatus.Unsubscribed) {
            // Decided by an administrator
            return;
        }
        const countFrom = new Map(row ? [[memberId, row.changedAt]] : []);
        const history = (await this.getHistories([memberId], organizationId, now, countFrom)).get(
            memberId,
        )!;
        const isGone = wasGone(history.end);
        if (history.isLongRegistered && !(isGone && history.isUnsubscribed)) {
            // Trusted already
            return;
        }
        // They can be registered in another group
        const start = isGone ? now : new Date(history.start);
        if (start <= (row?.changedAt ?? registeredAt)) {
            return;
        }
        if (!row) {
            // Unsubscribed before we stored it
            row = new MemberTrust();
            row.organizationId = organizationId;
            row.memberId = memberId;
            row.status = MemberTrustStatus.Unsubscribed;
            row.reason = MemberTrustReason.Admin;
        }
        row.changedAt = start;
        await row.save();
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
            const current = await this.getCurrentMembers(members, organizationId);
            const find = (id: string) =>
                rows.find((r) => r.memberId === id && r.organizationId === organizationId);
            const base = find(baseId);
            const other = find(otherId);
            if (!base || !other) {
                const row = (base ?? other)!;
                const withoutRow = members.filter((m) => m.id !== row.memberId);
                if (
                    row.status === MemberTrustStatus.Unsubscribed &&
                    (current.has(row.memberId)
                        ? (await this.getTrusted(withoutRow, organizationId)).size > 0
                        : withoutRow.some((m) => current.has(m.id)))
                ) {
                    // Only the double was unsubscribed. When the double registered again, the other one has to be trusted
                    await row.delete();
                } else if (other) {
                    other.memberId = baseId;
                    await other.save();
                }
                continue;
            }
            const { Unsubscribed, Declined, Trusted } = MemberTrustStatus;
            // Being a member already is no decision, so it does not replace one
            const isOnlyExisting =
                base.reason === MemberTrustReason.Existing && other.status === Trusted;
            let usesOther =
                base.status === Unsubscribed || other.status === Declined || isOnlyExisting;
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
