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
/** Between two registrations, for example when a member moves to another group */
const maximumGap = 24 * 60 * 60 * 1000;

/**
 * Everyone can register online, so a new member has to be trusted before they see the names and pictures of other
 * (often minor) members. A member who is registered now is trusted by an organization when:
 * - it stored that: an administrator registered or confirmed them, or they were a member before this existed
 * - or they are registered for at least three months without interruption, counted again after an administrator
 *   unsubscribed them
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
    private static async getCurrentMembers(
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
     * Since when these members are registered without interruption, by member id. Also counts registrations that ended,
     * and those of groups that were deleted afterwards.
     */
    private static async getRegisteredSince(
        memberIds: string[],
        organizationId: string,
        now: Date,
    ): Promise<Map<string, Date>> {
        const result = new Map<string, Date>();
        if (memberIds.length === 0) {
            return result;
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
                    periodEnds.get(registration.periodId),
                    registration.deactivatedAt,
                    group?.deletedAt,
                ].filter((date) => !!date);
                return {
                    memberId: registration.memberId,
                    isMembership: group?.type === GroupType.Membership,
                    start: registration.registeredAt!,
                    end: Math.min(...ends.map((date) => date.getTime())),
                };
            })
            .filter((span) => span.isMembership)
            .sort((a, b) => b.end - a.end);

        for (const memberId of memberIds) {
            let since = now;
            for (const { start, end } of spans.filter((s) => s.memberId === memberId)) {
                if (end < since.getTime() - maximumGap) {
                    break;
                }
                if (start < since) {
                    since = start;
                }
            }
            result.set(memberId, since);
        }
        return result;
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
        const trustedSince = Formatter.luxon(now).minus({ months: trustedAfterMonths }).toJSDate();

        const undecided: string[] = [];

        for (const member of members) {
            const row = rows.find((r) => r.memberId === member.id);
            if (row?.status === MemberTrustStatus.Trusted) {
                trusted.add(member.id);
            } else if (
                !row ||
                // Someone who registers again keeps the date of the first registration
                (row.status === MemberTrustStatus.Unsubscribed && row.changedAt <= trustedSince)
            ) {
                undecided.push(member.id);
            }
        }

        for (const [id, since] of await this.getRegisteredSince(undecided, organizationId, now)) {
            if (since <= trustedSince) {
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
