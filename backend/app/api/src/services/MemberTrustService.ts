import type { MemberWithUsersRegistrationsAndGroups } from '@stamhoofd/models';
import { Member, Organization, RegistrationPeriod } from '@stamhoofd/models';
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
    /** Also the registrations that ended */
    private static getRegistrations(member: Members[number], organizationId: string) {
        return member.registrations.filter(
            (r) =>
                r.organizationId === organizationId &&
                r.registeredAt !== null &&
                r.group.type === GroupType.Membership &&
                r.group.deletedAt === null,
        );
    }

    private static getActiveRegistrations(member: Members[number], organizationId: string) {
        return this.getRegistrations(member, organizationId).filter(
            (r) => r.deactivatedAt === null,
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
            this.getRegistrations(m, organizationId).map((r) => r.periodId),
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
        const trustedSince = Formatter.luxon(now).minus({ months: trustedAfterMonths }).toJSDate();

        for (const member of members) {
            const row = rows.find((r) => r.memberId === member.id);
            if (row && row.status !== MemberTrustStatus.Unsubscribed) {
                if (row.status === MemberTrustStatus.Trusted) {
                    trusted.add(member.id);
                }
                continue;
            }
            if (row && row.changedAt > trustedSince) {
                // Someone who registers again soon keeps the date of the first registration
                continue;
            }

            const periods = this.getRegistrations(member, organizationId)
                .map((r) => {
                    const end = current.get(member.id)!.includes(r)
                        ? now
                        : periodEnds.get(r.periodId)!;
                    return {
                        start: r.registeredAt!,
                        end: r.deactivatedAt && r.deactivatedAt < end ? r.deactivatedAt : end,
                    };
                })
                .sort((a, b) => b.end.getTime() - a.end.getTime());
            let registeredSince = now;
            for (const { start, end } of periods) {
                if (end.getTime() < registeredSince.getTime() - maximumGap) {
                    break;
                }
                if (start < registeredSince) {
                    registeredSince = start;
                }
            }
            if (registeredSince <= trustedSince) {
                trusted.add(member.id);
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
