import { SimpleError, isSimpleError } from '@stamhoofd/common-errors';
import type { MemberWithUsersRegistrationsAndGroups, Organization, User } from '@stamhoofd/models';
import { Event, Group, Member, RegistrationPeriod, Registration } from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import { compileToSQLFilter, SQL, SQLWhereExists } from '@stamhoofd/node-sql';
import type { Image, StamhoofdFilter } from '@stamhoofd/structures';
import { compileToInMemoryFilter, GroupType } from '@stamhoofd/structures';
import type {
    AttendanceAnswerRequest,
    AttendanceChange,
} from '@stamhoofd/structures/attendance/Attendance.js';
import {
    AttendanceAnswer,
    AttendanceResult,
    AttendeesVisibility,
    EventAttendance,
    EventAttendanceList,
    EventAttendee,
    getAttendanceResult,
    MemberAttendance,
    MemberEventAttendance,
    OwnAttendance,
} from '@stamhoofd/structures/attendance/Attendance.js';
import type { AudienceMember } from '@stamhoofd/structures/attendance/audienceInMemoryFilterCompilers.js';
import { audienceInMemoryFilterCompilers } from '@stamhoofd/structures/attendance/audienceInMemoryFilterCompilers.js';
import {
    getEventAttendanceListFilter,
    getEventAudienceFilter,
} from '@stamhoofd/structures/attendance/getEventAudienceFilter.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { hasAttendanceFeature } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { getMemberScopeFilter } from '../endpoints/global/members/helpers/getMemberScopeFilter.js';
import { AdminPermissionChecker } from '../helpers/AdminPermissionChecker.js';
import { Context } from '../helpers/Context.js';
import { internalAudienceFilterCompilers } from '../sql-filters/internal-event-audience.js';
import { eventFilterCompilers } from '../sql-filters/events.js';
import { memberFilterCompilers } from '../sql-filters/members.js';
import { MemberTrustService } from './MemberTrustService.js';
import { ProfilePictureService } from './ProfilePictureService.js';

type LoadedMember = MemberWithUsersRegistrationsAndGroups;
type OrganizationEvent = Event & { organizationId: string };

type Change = {
    memberId: string;
    answer?: AttendanceAnswer | null;
    result?: AttendanceResult | null;
    reason?: string | null;
};
type Values = Record<string, string | Date | null>;

const maximumReasonLength = 1000;
const answerOrder = [AttendanceAnswer.Present, AttendanceAnswer.Maybe, AttendanceAnswer.Absent];

/**
 * Who is coming to an event, and who was there.
 *
 * The answer of before the event and the recorded result are stored apart in one row per member. Every change only
 * writes its own columns of one row, so administrators can record the attendance together.
 */
export class AttendanceService {
    static isEnabled(event: Event, organization: Organization): event is OrganizationEvent {
        return (
            event.organizationId === organization.id &&
            event.meta.attendanceEnabled &&
            hasAttendanceFeature({ platform: Context.auth.platform, organization })
        );
    }

    static assertFeature(organization: Organization) {
        if (!hasAttendanceFeature({ platform: Context.auth.platform, organization })) {
            throw new SimpleError({
                code: 'not_found',
                message: 'This organization does not use attendance',
                statusCode: 404,
            });
        }
    }

    /**
     * Loads an event that keeps attendance. Events of a platform never do: a member would see thousands of strangers.
     */
    static async getEventOrThrow(
        id: string,
    ): Promise<{ event: OrganizationEvent; organization: Organization }> {
        const event = await Event.getByID(id);
        const organization = event?.organizationId
            ? await Context.auth.getOrganization(event.organizationId)
            : null;

        if (
            !event ||
            !organization ||
            (Context.organization && Context.organization.id !== organization.id) ||
            !this.isEnabled(event, organization)
        ) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Event not found or it does not keep attendance',
                human: $t('Er worden geen aanwezigheden bijgehouden voor deze activiteit'),
                statusCode: 404,
            });
        }
        return { event, organization };
    }

    // ---- Who the event is meant for

    /** An event without a period only has an audience when it is limited to groups */
    private static async getPeriodId(event: OrganizationEvent): Promise<string> {
        return (
            (await RegistrationPeriod.getByDate(event.startDate, event.organizationId))?.id ?? ''
        );
    }

    /** The same as getPeriodId, for many events */
    private static async getPeriodIdFinder(organizationIds: string[]) {
        const periods = await RegistrationPeriod.select()
            .where('organizationId', STAMHOOFD.userMode === 'organization' ? organizationIds : null)
            .fetch();
        return (event: OrganizationEvent) =>
            periods.find(
                (p) =>
                    (p.organizationId === null || p.organizationId === event.organizationId) &&
                    p.startDate <= event.startDate &&
                    p.endDate >= event.startDate,
            )?.id ?? null;
    }

    private static getActiveRegistrations(member: LoadedMember) {
        return member.registrations.filter(
            (r) =>
                r.registeredAt !== null && r.deactivatedAt === null && r.group.deletedAt === null,
        );
    }

    /**
     * The registrations that make the event meant for this member. Empty when it isn't.
     */
    private static getAudienceRegistrations(
        event: OrganizationEvent,
        periodId: string,
        member: LoadedMember,
    ) {
        const matches = compileToInMemoryFilter(
            getEventAudienceFilter(event, periodId),
            audienceInMemoryFilterCompilers,
        );
        return member.registrations.filter(
            (r) =>
                r.registeredAt !== null &&
                r.group.deletedAt === null &&
                matches({
                    birthYear: member.details.trackedBirthYear,
                    registrations: [
                        {
                            organizationId: r.organizationId,
                            periodId: r.periodId,
                            groupId: r.groupId,
                            registeredAt: r.registeredAt,
                            deactivatedAt: r.deactivatedAt,
                            group: {
                                type: r.group.type,
                                defaultAgeGroupId: r.group.defaultAgeGroupId,
                            },
                        },
                    ],
                } satisfies AudienceMember),
        );
    }

    private static canMemberAnswer(
        event: OrganizationEvent,
        periodId: string,
        member: LoadedMember,
    ) {
        return (
            event.meta.allowNonMembers ||
            this.getAudienceRegistrations(event, periodId, member).length > 0
        );
    }

    private static getGroupNames(registrations: { group: Group }[]) {
        return Formatter.uniqueArray(registrations.map((r) => r.group.settings.name.toString()));
    }

    private static getPicture(member: Member, organization: Organization): Image | null {
        if (!ProfilePictureService.isEnabled(Context.auth.platform, organization)) {
            return null;
        }
        ProfilePictureService.cacheLonger(member.details.profilePicture);
        return member.details.profilePicture;
    }

    // ---- Administrators

    /**
     * The members in the attendance list that the current administrator can access
     */
    private static async getMembersInList(
        event: OrganizationEvent,
        memberIds?: string[],
    ): Promise<Member[]> {
        const query = Member.select()
            .setMaxExecutionTime(15 * 1000)
            .from(SQL.table('members'))
            .where(
                await compileToSQLFilter(
                    getEventAttendanceListFilter(event, await this.getPeriodId(event)),
                    internalAudienceFilterCompilers,
                ),
            );

        if (memberIds) {
            query.where('id', memberIds);
        }
        if (STAMHOOFD.userMode === 'organization') {
            query.where('organizationId', event.organizationId);
        }

        const hasAllMembers =
            Context.auth.canAccessAllPlatformMembers(PermissionLevel.Read) ||
            (await Context.auth.hasFullAccess(event.organizationId));
        if (!hasAllMembers) {
            let scope: StamhoofdFilter | undefined;
            try {
                scope = await getMemberScopeFilter();
            } catch (error) {
                if (!isSimpleError(error)) {
                    throw error;
                }
                throw Context.auth.error(
                    $t('Je hebt geen toegang tot de leden voor wie deze activiteit bedoeld is'),
                );
            }
            if (scope) {
                query.where(
                    await compileToSQLFilter(scope, memberFilterCompilers(event.organizationId)),
                );
            }
        }

        return await query.orderBy('firstName').orderBy('lastName').orderBy('id').fetch();
    }

    static async getList(
        event: OrganizationEvent,
        organization: Organization,
        memberIds?: string[],
    ): Promise<EventAttendanceList> {
        const members = await this.getMembersInList(event, memberIds);
        const query = Attendance.select().where('eventId', event.id);
        if (memberIds) {
            query.where('memberId', memberIds);
        }
        const rows = new Map((await query.fetch()).map((r) => [r.memberId, r]));
        const groups = await this.getGroupNamesByMember(event, members);

        return EventAttendanceList.create({
            isTaken: await this.isTaken(event),
            attendances: members.map((member) => {
                const row = rows.get(member.id);
                return EventAttendance.create({
                    id: member.id,
                    firstName: member.details.firstName,
                    lastName: member.details.lastName,
                    picture: this.getPicture(member, organization),
                    groups: groups.get(member.id) ?? [],
                    answer: row?.answer ?? null,
                    result: row?.result ?? null,
                    reason: row?.reason ?? null,
                });
            }),
        });
    }

    private static async isTaken(event: OrganizationEvent): Promise<boolean> {
        const present = await Attendance.select()
            .where('eventId', event.id)
            .where('result', AttendanceResult.Present)
            .first(false);
        return present !== null;
    }

    private static async getGroupNamesByMember(
        event: OrganizationEvent,
        members: Member[],
    ): Promise<Map<string, string[]>> {
        const result = new Map<string, string[]>();
        const periodId = await this.getPeriodId(event);
        if (members.length === 0 || (!event.meta.groups && !periodId)) {
            return result;
        }

        const groups = (
            event.meta.groups
                ? await Group.getByIDs(...event.meta.groups.map((g) => g.id))
                : await Group.getAll(event.organizationId, periodId)
        ).filter((g) => g.type === GroupType.Membership && !g.deletedAt);
        if (groups.length === 0) {
            return result;
        }

        const registrations = await Registration.select()
            .where(
                'groupId',
                groups.map((g) => g.id),
            )
            .where(
                'memberId',
                members.map((m) => m.id),
            )
            .whereNot('registeredAt', null)
            .where('deactivatedAt', null)
            .fetch();
        for (const { memberId, groupId } of registrations) {
            const name = groups.find((g) => g.id === groupId)!.settings.name.toString();
            result.set(
                memberId,
                Formatter.uniqueArray([...(result.get(memberId) ?? []), name]).sort(),
            );
        }
        return result;
    }

    /**
     * Returns the changed members
     */
    static async change(
        event: OrganizationEvent,
        organization: Organization,
        changes: AttendanceChange[],
        user: User,
    ): Promise<EventAttendanceList> {
        const memberIds = Formatter.uniqueArray(changes.map((c) => c.memberId));
        if (memberIds.length === 0) {
            return EventAttendanceList.create({});
        }

        // Only members the administrator can see in the list
        const allowed = new Set((await this.getMembersInList(event, memberIds)).map((m) => m.id));
        if (memberIds.some((id) => !allowed.has(id))) {
            throw Context.auth.memberNotFoundOrNoAccess();
        }

        for (const { answer } of changes) {
            if (answer) {
                this.validateAnswer(answer, organization);
            }
        }
        await this.save(event, user, changes);
        return await this.getList(event, organization, memberIds);
    }

    private static validateAnswer(answer: AttendanceAnswer, organization: Organization) {
        if (answer === AttendanceAnswer.Maybe && !organization.meta.attendanceMaybe) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'answer',
                message: 'Maybe is disabled for this organization',
                human: $t("Je kan niet meer 'misschien' antwoorden"),
                statusCode: 400,
            });
        }
    }

    /**
     * Only writes the columns that change, so two people can save at the same time.
     */
    private static async save(event: OrganizationEvent, user: User, changes: Change[]) {
        const now = new Date();
        now.setMilliseconds(0);

        const members = new Map<string, Values>();
        for (const change of changes) {
            members.set(change.memberId, {
                ...members.get(change.memberId),
                ...this.getValues(change, user, now),
            });
        }

        // One query for all members with the same columns. Always in the same order, so two administrators who record the
        // same members never wait for each other.
        const batches = new Map<string, (Values & { memberId: string })[]>();
        for (const [memberId, values] of [...members].sort(([a], [b]) => a.localeCompare(b))) {
            const key = Object.keys(values).sort().join(',');
            batches.set(key, [...(batches.get(key) ?? []), { ...values, memberId }]);
        }

        for (const batch of batches.values()) {
            const columns = Object.keys(batch[0]);
            await SQL.insert(Attendance.table)
                .columns('id', 'eventId', 'createdAt', ...columns)
                .values(
                    ...batch.map((values) => [
                        uuidv4(),
                        event.id,
                        now,
                        ...columns.map((column) => values[column]),
                    ]),
                )
                .as('v')
                .onDuplicateKeyUpdate(
                    ...columns.map((column) => SQL.assignment(column, SQL.column('v', column))),
                )
                .insert();
        }
    }

    private static getValues(change: Change, user: User, now: Date): Values {
        const values: Values = { updatedAt: now };

        if (change.answer !== undefined) {
            values.answer = change.answer;
            values.answeredAt = change.answer === null ? null : now;
            values.answeredBy = change.answer === null ? null : user.id;
        }
        if (change.result !== undefined) {
            values.result = change.result;
            values.resultAt = change.result === null ? null : now;
            values.resultBy = change.result === null ? null : user.id;
        }
        if (change.answer === AttendanceAnswer.Present) {
            values.reason = null;
            values.reasonBy = null;
        } else if (change.reason !== undefined) {
            const reason = change.reason?.trim() ?? '';
            if (reason.length > maximumReasonLength) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: 'reason',
                    message: 'Reason is too long',
                    human: $t('Deze reden is te lang'),
                    statusCode: 400,
                });
            }
            values.reason = reason || null;
            values.reasonBy = reason ? user.id : null;
        }
        return values;
    }

    // ---- Members

    private static async getOwnMembers(): Promise<LoadedMember[]> {
        const members = await Member.getMembersWithRegistrationForUser(
            Context.impersonatedUserOrUser,
        );
        // Without an order, the children of a family change places
        return members.sort((a, b) => a.details.name.localeCompare(b.details.name));
    }

    private static async getEventForMembersOrThrow(id: string) {
        const { event, organization } = await this.getEventOrThrow(id);
        if (!event.meta.visible || !event.meta.attendanceByMembers) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Members can not answer for this event',
                human: $t('Je kan niet laten weten of je naar deze activiteit komt'),
                statusCode: 404,
            });
        }
        return { event, organization };
    }

    static async getForUser(eventId: string): Promise<MemberEventAttendance> {
        const { event, organization } = await this.getEventForMembersOrThrow(eventId);
        const periodId = await this.getPeriodId(event);
        const members = await this.getOwnMembers();
        const own = members.filter((m) => this.canMemberAnswer(event, periodId, m));

        const response = MemberEventAttendance.create({
            canAnswer: event.startDate > new Date(),
            allowMaybe: organization.meta.attendanceMaybe,
            visibility: AttendeesVisibility.Hidden,
        });
        if (own.length === 0) {
            // Never tell anything to someone the event is not meant for
            response.canAnswer = false;
            return response;
        }

        const rows = await Attendance.select().where('eventId', event.id).fetch();
        response.own = own.map((m) =>
            this.getOwnStructure(
                event,
                m,
                organization,
                rows.find((r) => r.memberId === m.id),
                members,
            ),
        );

        if (
            !organization.meta.showAttendances ||
            !(await this.canShowAttendees(event.organizationId))
        ) {
            return response;
        }
        if ((await MemberTrustService.getTrusted(own, event.organizationId)).size === 0) {
            // An event can also be open for people who are no member. There is nothing to confirm for them.
            const isMember = own.some((m) =>
                this.getActiveRegistrations(m).some(
                    (r) =>
                        r.organizationId === event.organizationId &&
                        r.group.type === GroupType.Membership,
                ),
            );
            if (isMember) {
                response.visibility = AttendeesVisibility.NotTrusted;
            }
            return response;
        }

        response.visibility = AttendeesVisibility.Visible;
        const answered = rows.filter((r) => r.answer !== null);
        for (const member of await Member.getBlobByIds(...answered.map((r) => r.memberId))) {
            const registrations = this.getAudienceRegistrations(event, periodId, member);
            if (registrations.length === 0 && !event.meta.allowNonMembers) {
                // Left the group after answering
                continue;
            }
            response.attendees.push(
                EventAttendee.create({
                    name: member.details.name,
                    picture: this.getPicture(member, organization),
                    groups: this.getGroupNames(registrations),
                    answer: answered.find((r) => r.memberId === member.id)!.answer!,
                }),
            );
        }
        response.attendees.sort(
            (a, b) =>
                answerOrder.indexOf(a.answer) - answerOrder.indexOf(b.answer) ||
                a.name.localeCompare(b.name),
        );
        return response;
    }

    /**
     * An administrator can sign in as a member who is also registered at another organization, and then sees no more of
     * that organization than they already could.
     */
    private static async canShowAttendees(organizationId: string): Promise<boolean> {
        if (!Context.isImpersonating) {
            return true;
        }
        if (!Context.user) {
            return false;
        }
        const administrator = new AdminPermissionChecker(
            Context.user,
            Context.auth.platform,
            Context.organization,
        );
        return await administrator.hasFullAccess(organizationId);
    }

    private static getOwnStructure(
        event: OrganizationEvent,
        member: LoadedMember,
        organization: Organization,
        row: Attendance | undefined,
        /** All members of the account */
        family: LoadedMember[],
    ): OwnAttendance {
        return OwnAttendance.create({
            eventId: event.id,
            memberId: member.id,
            firstName: member.details.firstName,
            lastName: member.details.lastName,
            picture: this.getPicture(member, organization),
            answer: row?.answer ?? null,
            // What an administrator wrote is not meant for the member
            reason: member.users.some((u) => u.id === row?.reasonBy) ? row!.reason : null,
            isSelf: family.length === 1 && (member.details.age ?? 0) >= 18,
            needsRegistration:
                event.groupId !== null &&
                !this.getActiveRegistrations(member).some((r) => r.groupId === event.groupId),
        });
    }

    static async answer(
        eventId: string,
        { memberId, answer, reason }: AttendanceAnswerRequest,
        user: User,
    ): Promise<MemberEventAttendance> {
        const { event, organization } = await this.getEventForMembersOrThrow(eventId);
        const periodId = await this.getPeriodId(event);
        const member = (await this.getOwnMembers()).find((m) => m.id === memberId);

        if (!member || !this.canMemberAnswer(event, periodId, member)) {
            throw new SimpleError({
                code: 'not_found',
                message: 'This event is not meant for this member',
                human: $t('Deze activiteit is niet voor dit lid bedoeld'),
                statusCode: 404,
            });
        }
        if (event.startDate <= new Date()) {
            throw new SimpleError({
                code: 'event_started',
                message: 'The event already started',
                human: $t('De activiteit is al begonnen. Je kan je antwoord niet meer aanpassen.'),
                statusCode: 400,
            });
        }
        this.validateAnswer(answer, organization);
        await this.save(event, user, [{ memberId: member.id, answer, reason }]);
        return await this.getForUser(event.id);
    }

    /**
     * The members of the user who can answer for an upcoming event, for the list of events
     */
    static async getOwnUpcoming(): Promise<OwnAttendance[]> {
        const members = await this.getOwnMembers();
        const organizationIds = Context.organization
            ? [Context.organization.id]
            : Formatter.uniqueArray(
                  members.flatMap((m) =>
                      this.getActiveRegistrations(m).map((r) => r.organizationId),
                  ),
              );
        if (members.length === 0 || organizationIds.length === 0) {
            return [];
        }

        const events = await Event.select()
            .where('organizationId', organizationIds)
            .where('startDate', '>', new Date())
            .where(
                await compileToSQLFilter(
                    { 'meta.visible': true, 'meta.attendanceEnabled': true },
                    eventFilterCompilers,
                ),
            )
            .orderBy('startDate')
            .limit(200)
            .fetch();
        const result: OwnAttendance[] = [];
        const rows =
            events.length === 0
                ? []
                : await Attendance.select()
                      .where(
                          'eventId',
                          events.map((e) => e.id),
                      )
                      .where(
                          'memberId',
                          members.map((m) => m.id),
                      )
                      .fetch();

        const getPeriodId = await this.getPeriodIdFinder(organizationIds);
        for (const event of events) {
            const organization = await Context.auth.getOrganization(event.organizationId!);
            if (
                !this.isEnabled(event, organization) ||
                !event.meta.visible ||
                !event.meta.attendanceByMembers
            ) {
                continue;
            }
            const periodId = getPeriodId(event) ?? '';
            for (const member of members) {
                if (this.canMemberAnswer(event, periodId, member)) {
                    result.push(
                        this.getOwnStructure(
                            event,
                            member,
                            organization,
                            rows.find((r) => r.eventId === event.id && r.memberId === member.id),
                            members,
                        ),
                    );
                }
            }
        }
        return result;
    }

    // ---- The attendance of one member

    /**
     * Events with recorded attendance that were meant for the member when they took place
     */
    static async getForMember(
        member: LoadedMember,
        organization: Organization,
    ): Promise<MemberAttendance[]> {
        const events = await Event.select()
            .where('organizationId', organization.id)
            .where('startDate', '<=', new Date())
            .where(
                new SQLWhereExists(
                    SQL.select()
                        .from(SQL.table(Attendance.table))
                        .where(SQL.column(Attendance.table, 'eventId'), SQL.column('events', 'id'))
                        .where(SQL.column(Attendance.table, 'result'), AttendanceResult.Present),
                ),
            )
            .orderBy('startDate', 'DESC')
            .fetch();
        const rows = await Attendance.select().where('memberId', member.id).fetch();
        const getPeriodId = await this.getPeriodIdFinder([organization.id]);
        const result: MemberAttendance[] = [];

        for (const event of events) {
            if (!this.isEnabled(event, organization) || !(await Context.auth.canReadEvent(event))) {
                continue;
            }
            const row = rows.find((r) => r.eventId === event.id);
            const periodId = getPeriodId(event);
            if (
                !row?.result &&
                this.getAudienceRegistrations(event, periodId ?? '', member).length === 0
            ) {
                continue;
            }
            const answer = row?.answer ?? null;
            result.push(
                MemberAttendance.create({
                    id: event.id,
                    name: event.name,
                    typeId: event.typeId,
                    periodId,
                    startDate: event.startDate,
                    endDate: event.endDate,
                    answer,
                    result: getAttendanceResult({ answer, result: row?.result ?? null }),
                    reason: row?.reason ?? null,
                }),
            );
        }
        return result;
    }

    // ---- Maintenance

    /**
     * Run before `other` is deleted. For the same event the recorded result wins, and otherwise the last answer.
     */
    static async merge(baseId: string, otherId: string) {
        const rows = await Attendance.select().where('memberId', [baseId, otherId]).fetch();
        for (const row of rows.filter((r) => r.memberId === otherId)) {
            const existing = rows.find((r) => r.memberId === baseId && r.eventId === row.eventId);
            if (!existing) {
                row.memberId = baseId;
                await row.save();
                continue;
            }
            if (!existing.result && row.result) {
                existing.result = row.result;
                existing.resultAt = row.resultAt;
                existing.resultBy = row.resultBy;
                if (row.reason) {
                    existing.reason = row.reason;
                    existing.reasonBy = row.reasonBy;
                }
            }
            if (row.answer && (!existing.answeredAt || row.answeredAt! > existing.answeredAt)) {
                existing.answer = row.answer;
                existing.answeredAt = row.answeredAt;
                existing.answeredBy = row.answeredBy;
                existing.reason = row.reason;
                existing.reasonBy = row.reasonBy;
            }
            await existing.save();
            await row.delete();
        }
    }

    /**
     * A reason can be about health, so it is only kept for a year after the event.
     */
    static async clearOldReasons(now: Date): Promise<number> {
        const before = Formatter.luxon(now).minus({ years: 1 }).toJSDate();
        const result = await Attendance.update()
            .set('reason', null)
            .set('reasonBy', null)
            .where('reason', '!=', null)
            .where(
                new SQLWhereExists(
                    SQL.select()
                        .from(SQL.table(Event.table))
                        .where(
                            SQL.column(Event.table, 'id'),
                            SQL.column(Attendance.table, 'eventId'),
                        )
                        .where(SQL.column(Event.table, 'endDate'), '<', before),
                ),
            )
            .update();
        return result.changedRows;
    }
}
