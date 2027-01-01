import { SimpleError, isSimpleError } from '@stamhoofd/common-errors';
import type { MemberWithUsersRegistrationsAndGroups, Organization, User } from '@stamhoofd/models';
import { Event, Group, Member, RegistrationPeriod, Registration } from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import {
    applySQLSorter,
    compileToSQLFilter,
    SQL,
    SQLAlias,
    SQLCount,
    SQLSelectAs,
    SQLWhereExists,
} from '@stamhoofd/node-sql';
import { QueueHandler } from '@stamhoofd/queues';
import type { Image, StamhoofdFilter } from '@stamhoofd/structures';
import {
    compileToInMemoryFilter,
    getSortFilter,
    GroupType,
    LimitedFilteredRequest,
    PaginatedResponse,
    SortItemDirection,
} from '@stamhoofd/structures';
import type {
    AttendanceAnswerRequest,
    AttendanceChange,
    AttendanceChanges,
    AttendanceTotalsRequest,
    CompareAttendancesRequest,
} from '@stamhoofd/structures/attendance/Attendance.js';
import {
    AttendanceAnswer,
    AttendanceResult,
    AttendanceTotals,
    AttendeesVisibility,
    EventAttendance,
    EventAttendanceList,
    EventAttendanceResults,
    EventAttendee,
    MemberAttendance,
    MemberEventAttendance,
    OwnAttendance,
} from '@stamhoofd/structures/attendance/Attendance.js';
import {
    getAttendanceDeadline,
    hasAttendanceAnswers,
    isAttendanceAnswerOpen,
} from '@stamhoofd/structures/attendance/attendanceAnswerPeriod.js';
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
import { eventSorters } from '../sql-sorters/events.js';
import { getMemberScopeFilter } from '../endpoints/global/members/helpers/getMemberScopeFilter.js';
import { AdminPermissionChecker } from '../helpers/AdminPermissionChecker.js';
import { Context } from '../helpers/Context.js';
import { attendanceEventFilterCompilers } from '../sql-filters/attendances.js';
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
    /** Not even when the answer needs no reason */
    keepReason?: boolean;
};
type Values = Record<string, string | Date | null>;

const maximumReasonLength = 1000;
const notPresent = [AttendanceResult.Absent, AttendanceResult.Excused];
const answerOrder = [AttendanceAnswer.Present, AttendanceAnswer.Maybe, AttendanceAnswer.Absent];
/** Which result to keep when two members are merged */
const resultOrder = [AttendanceResult.Present, AttendanceResult.Excused, AttendanceResult.Absent];

/**
 * Who is coming to an event, and who was there.
 *
 * The answer of before the event and the recorded result are stored apart in one row per member. Every change only
 * writes its own columns of one row, so administrators can record the attendance together. Once someone is present,
 * everyone in the list has a result, so members who register or leave later don't change the attendance of past events.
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
            this.isRegisteredFor(event, member) ||
            this.getAudienceRegistrations(event, periodId, member).length > 0
        );
    }

    /** An administrator can also register someone for the event itself who it is not meant for */
    private static isRegisteredFor(event: OrganizationEvent, member: LoadedMember) {
        return (
            event.groupId !== null &&
            this.getActiveRegistrations(member).some((r) => r.groupId === event.groupId)
        );
    }

    private static getPicture(member: Member, organization: Organization): Image | null {
        if (!ProfilePictureService.isEnabled(Context.auth.platform, organization)) {
            return null;
        }
        ProfilePictureService.cacheLonger(member.details.profilePicture);
        return member.details.profilePicture;
    }

    /** Whether members have pictures in the member portal. In a platform, that portal has no organization. */
    private static hasMemberPictures(organization: Organization): boolean {
        return ProfilePictureService.isEnabled(
            Context.auth.platform,
            STAMHOOFD.userMode === 'organization' ? organization : null,
        );
    }

    // ---- Administrators

    /** @param memberIds only for these members */
    private static async getListWhere(event: OrganizationEvent, memberIds?: string[]) {
        const filter = getEventAttendanceListFilter(event, await this.getPeriodId(event));
        let where = await compileToSQLFilter(filter, internalAudienceFilterCompilers);
        if (memberIds) {
            where = where.and(SQL.column('members', 'id'), memberIds);
        } else if (STAMHOOFD.userMode === 'platform') {
            // Otherwise the database checks the filter for every member of the platform
            where = where.and(SQL.column('members', 'id'), await this.getCandidateIds(event));
        }
        return STAMHOOFD.userMode === 'organization'
            ? where.and(SQL.column('members', 'organizationId'), event.organizationId)
            : where;
    }

    /** Everyone who can be in the list of an event: only narrows down the filter */
    private static async getCandidateIds(event: OrganizationEvent): Promise<string[]> {
        const registrations = SQL.table('registrations');
        const registered = await SQL.select(SQL.column('registrations', 'memberId'))
            .from(registrations)
            .where(SQL.column('registrations', 'organizationId'), event.organizationId)
            .whereNot(SQL.column('registrations', 'registeredAt'), null)
            .groupBy(SQL.column('registrations', 'memberId'))
            .fetch();
        const rows = await SQL.select(SQL.column(Attendance.table, 'memberId'))
            .from(SQL.table(Attendance.table))
            .where(SQL.column(Attendance.table, 'eventId'), event.id)
            .fetch();
        return Formatter.uniqueArray([
            ...registered.map((row) => row.registrations.memberId as string),
            ...rows.map((row) => row[Attendance.table].memberId as string),
        ]);
    }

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
            .where(await this.getListWhere(event, memberIds));

        if (!(await Context.auth.canAccessAllMembersOfOrganization(event.organizationId))) {
            let scope: StamhoofdFilter | undefined;
            try {
                scope = await getMemberScopeFilter(undefined, {
                    includeWaitingLists: false,
                    // The admin app has no organization in the request
                    organization: await Context.auth.getOrganization(event.organizationId),
                });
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
            isEveryone: memberIds === undefined,
            isTaken: await this.isTaken(event),
            attendances: members.map((member) => {
                const row = rows.get(member.id);
                return EventAttendance.create({
                    id: member.id,
                    firstName: member.details.firstName,
                    lastName: member.details.lastName,
                    nickname: member.details.nickname,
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
        ).filter(
            (g) =>
                g.type === GroupType.Membership &&
                !g.deletedAt &&
                (!event.meta.defaultAgeGroupIds ||
                    (g.defaultAgeGroupId &&
                        event.meta.defaultAgeGroupIds.includes(g.defaultAgeGroupId))),
        );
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
            .fetch();
        for (const { memberId, groupId, registeredAt, deactivatedAt } of registrations) {
            // The same as in getEventAudienceFilter: the groups at the time of the event
            if (
                registeredAt! > event.endDate ||
                (deactivatedAt && deactivatedAt <= event.startDate)
            ) {
                continue;
            }
            const name = groups.find((g) => g.id === groupId)!.settings.name.toString();
            result.set(
                memberId,
                Formatter.uniqueArray([...(result.get(memberId) ?? []), name]).sort(),
            );
        }
        return result;
    }

    /**
     * Returns the changed members, or everyone if this recorded a result for everyone
     */
    static async change(
        event: OrganizationEvent,
        organization: Organization,
        { changes, recordEveryone }: AttendanceChanges,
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

        for (const { answer, reason } of changes) {
            if (answer) {
                this.validateAnswer(answer, organization);
            }
            this.validateReason(reason);
        }

        // One at a time, so two administrators who start together don't clear each other's results. Not across processes:
        // then someone who was excused in the very first change can become absent. Who is present is never cleared.
        const isRecordingEveryone = await QueueHandler.schedule({
            queue: 'event-attendance',
            id: event.id,
            handler: async () => {
                const isRecordingEveryone =
                    changes.some((c) => c.result === AttendanceResult.Present) &&
                    (recordEveryone || !(await this.isTaken(event)));
                if (isRecordingEveryone) {
                    await this.recordEveryone(event, user);
                }
                await this.save(event, user, changes);
                return isRecordingEveryone;
            },
        });
        return await this.getList(event, organization, isRecordingEveryone ? undefined : memberIds);
    }

    /**
     * Gives everyone in the list without a result one, also the members this administrator has no access to. This decides
     * for whom the event counts, so it does not depend on who registers or leaves afterwards.
     */
    private static async recordEveryone(event: OrganizationEvent, user: User) {
        if (!(await this.isTaken(event))) {
            // Someone was marked and unmarked before: who left since then should not be absent
            await Attendance.update()
                .set('result', null)
                .set('resultAt', null)
                .set('resultBy', null)
                .where('eventId', event.id)
                .where('result', notPresent)
                .update();
        }

        const members = await SQL.select(SQL.column('members', 'id'))
            .from(SQL.table('members'))
            .where(await this.getListWhere(event))
            .fetch();
        const memberIds = members.map((row) => row['members']['id'] as string).sort();
        if (memberIds.length === 0) {
            return;
        }

        const now = new Date();
        now.setMilliseconds(0);
        await SQL.insert(Attendance.table)
            .columns('id', 'eventId', 'memberId', 'createdAt', 'updatedAt')
            .values(...memberIds.map((memberId) => [uuidv4(), event.id, memberId, now, now]))
            .as('v')
            // Someone who answered already has a row
            .onDuplicateKeyUpdate(SQL.assignment('eventId', SQL.column('v', 'eventId')))
            .insert();

        await this.updateNotPresent(event, user, memberIds, null);
    }

    /**
     * Who is not marked as present is excused when they said they would not come, and absent otherwise.
     */
    private static async updateNotPresent(
        event: OrganizationEvent,
        user: User,
        memberIds: string[],
        /** Only changes members who have this result now */
        currentResult: AttendanceResult[] | null,
    ) {
        const now = new Date();
        now.setMilliseconds(0);
        await Attendance.update()
            .set(
                'result',
                SQL.if('answer', AttendanceAnswer.Absent)
                    .then(AttendanceResult.Excused)
                    .else(AttendanceResult.Absent),
            )
            .set('resultAt', now)
            .set('resultBy', user.id)
            .where('eventId', event.id)
            .where('memberId', memberIds)
            .where('result', currentResult)
            .update();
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

    private static validateReason(reason: string | null | undefined) {
        if ((reason?.trim() ?? '').length > maximumReasonLength) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'reason',
                message: 'Reason is too long',
                human: $t('Deze reden is te lang'),
                statusCode: 400,
            });
        }
    }

    /**
     * Only writes the columns that change, so two people can save at the same time.
     */
    private static async save(
        event: OrganizationEvent,
        user: User,
        changes: Change[],
        { keepResults = false }: { keepResults?: boolean } = {},
    ) {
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

        if (keepResults) {
            return;
        }
        // Another answer also changes the result of who is not present
        const undecided = Formatter.uniqueArray(changes.map((c) => c.memberId)).filter((id) => {
            const own = changes.filter((c) => c.memberId === id);
            const result = own.findLast((c) => c.result !== undefined)?.result;
            return (
                result === null || (result === undefined && own.some((c) => c.answer !== undefined))
            );
        });
        if (undecided.length) {
            await this.updateNotPresent(event, user, undecided, notPresent);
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
            // Null becomes excused afterwards when that is the answer
            values.result = change.result ?? AttendanceResult.Absent;
            values.resultAt = now;
            values.resultBy = user.id;
        }
        if (change.keepReason) {
            return values;
        }
        if (change.answer === AttendanceAnswer.Present || change.answer === null) {
            values.reason = null;
            values.reasonBy = null;
        } else if (change.reason !== undefined) {
            const reason = change.reason?.trim() ?? '';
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
        if (!hasAttendanceAnswers(event)) {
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
            canAnswer: isAttendanceAnswerOpen(event),
            allowMaybe: organization.meta.attendanceMaybe,
            canChangePictures: this.hasMemberPictures(organization),
            visibility: AttendeesVisibility.Hidden,
        });
        if (own.length === 0) {
            // Never tell anything to someone the event is not meant for
            response.canAnswer = false;
            return response;
        }

        const showAttendees =
            event.meta.showAttendances &&
            // Who was at an event is nobody else's business afterwards
            event.endDate > new Date() &&
            (await this.canShowAttendees(event.organizationId));
        const query = Attendance.select().where('eventId', event.id);
        if (!showAttendees) {
            query.where(
                'memberId',
                own.map((m) => m.id),
            );
        }
        const rows = await query.fetch();
        response.own = own.map((m) =>
            this.getOwnStructure(
                event,
                m,
                organization,
                rows.find((r) => r.memberId === m.id),
                members,
            ),
        );

        if (!showAttendees) {
            return response;
        }
        if ((await MemberTrustService.getTrusted(own, event.organizationId)).size === 0) {
            // An event can also be open for people who are no member. There is nothing to confirm for them.
            const current = await MemberTrustService.getCurrentMembers(own, event.organizationId);
            if (current.size > 0) {
                response.visibility = AttendeesVisibility.NotTrusted;
            }
            return response;
        }

        response.visibility = AttendeesVisibility.Visible;
        const answered = rows.filter((r) => r.answer !== null);
        for (const member of await Member.getBlobByIds(...answered.map((r) => r.memberId))) {
            if (!this.canMemberAnswer(event, periodId, member)) {
                // Left the group after answering
                continue;
            }
            const answer = answered.find((r) => r.memberId === member.id)!.answer!;
            if (!member.details.showInAttendances?.value) {
                response.anonymousAnswers.push(answer);
                continue;
            }
            response.attendees.push(
                EventAttendee.create({
                    name: member.details.publicName,
                    picture:
                        member.details.pictureConsent && this.hasMemberPictures(organization)
                            ? this.getPicture(member, organization)
                            : null,
                    answer,
                }),
            );
        }
        response.attendees.sort(
            (a, b) =>
                answerOrder.indexOf(a.answer) - answerOrder.indexOf(b.answer) ||
                a.name.localeCompare(b.name),
        );
        // Without the order of the database, which tells that an answer is of the same member as before
        response.anonymousAnswers.sort((a, b) => answerOrder.indexOf(a) - answerOrder.indexOf(b));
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

    /**
     * Only used to address someone as “you”. A parent often fills in their own address for a child, so for a minor
     * the parents need another address.
     */
    private static isCurrentUser({ details }: LoadedMember, family: LoadedMember[]): boolean {
        const isOwnEmail = (email: string) =>
            email.toLowerCase() === Context.auth.user.email.toLowerCase();
        const parentEmails = details.getParentEmails();
        if (parentEmails.some(isOwnEmail)) {
            return false;
        }
        const isAdult = (details.age ?? 0) >= 18;
        if (details.getMemberEmails().some(isOwnEmail)) {
            return isAdult || parentEmails.length > 0;
        }
        return isAdult && family.length === 1 && details.getMemberEmails().length === 0;
    }

    private static getOwnStructure(
        event: OrganizationEvent,
        member: LoadedMember,
        organization: Organization,
        row: Attendance | undefined,
        /** All members of the account */
        family: LoadedMember[],
    ): OwnAttendance {
        const picture = this.hasMemberPictures(organization)
            ? this.getPicture(member, organization)
            : null;
        return OwnAttendance.create({
            eventId: event.id,
            memberId: member.id,
            firstName: member.details.firstName,
            lastName: member.details.lastName,
            showInAttendances: member.details.showInAttendances?.value ?? null,
            picture,
            needsPictureConsent:
                !!picture &&
                !!member.details.showInAttendances?.value &&
                member.details.pictureConsent === null,
            answer: row?.answer ?? null,
            // What an administrator wrote is not meant for the member. Who comes after all can still have a reason, of the
            // result that was recorded before.
            reason:
                row?.answer !== AttendanceAnswer.Present &&
                member.users.some((u) => u.id === row?.reasonBy)
                    ? row!.reason
                    : null,
            isSelf: this.isCurrentUser(member, family),
            needsRegistration: event.groupId !== null && !this.isRegisteredFor(event, member),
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
        if (!isAttendanceAnswerOpen(event)) {
            throw new SimpleError({
                code: 'answers_closed',
                message: 'Members can not answer for this event now',
                human:
                    event.meta.attendanceDaysBefore !== 0
                        ? $t('Je kon antwoorden tot {date}.', {
                              date: Formatter.dateTimeWithDay(getAttendanceDeadline(event)),
                          })
                        : $t(
                              'De activiteit is al begonnen. Je kan je antwoord niet meer aanpassen.',
                          ),
                statusCode: 400,
            });
        }
        this.validateAnswer(answer, organization);
        this.validateReason(reason);
        // In the same queue as the changes of administrators, so a reason they save now is not removed
        await QueueHandler.schedule({
            queue: 'event-attendance',
            id: event.id,
            handler: async () => {
                const row = await Attendance.select()
                    .where('eventId', event.id)
                    .where('memberId', member.id)
                    .first(false);
                // The member does not see the reason of an administrator, so sending none does not remove it
                const hasHiddenReason =
                    !!row?.reason && !member.users.some((u) => u.id === row.reasonBy);
                // Members can answer while an administrator records who is there. What was recorded stays the same.
                const change: Change = {
                    memberId: member.id,
                    answer,
                    ...(!reason && hasHiddenReason ? {} : { reason }),
                    keepReason:
                        !!row?.result &&
                        ((!reason && hasHiddenReason) || answer === AttendanceAnswer.Present),
                };
                await this.save(event, user, [change], { keepResults: true });
            },
        });
        return await this.getForUser(event.id);
    }

    /**
     * The members of the user who can answer for an upcoming event, or one that is going on, for the list of events
     */
    static async getOwnUpcoming(): Promise<OwnAttendance[]> {
        const members = await this.getOwnMembers();
        const allOrganizationIds = Context.organization
            ? [Context.organization.id]
            : Formatter.uniqueArray(
                  members.flatMap((m) =>
                      this.getActiveRegistrations(m).map((r) => r.organizationId),
                  ),
              );
        const organizationIds: string[] = [];
        for (const id of allOrganizationIds) {
            const organization = await Context.auth.getOrganization(id);
            if (hasAttendanceFeature({ platform: Context.auth.platform, organization })) {
                organizationIds.push(id);
            }
        }
        if (members.length === 0 || organizationIds.length === 0) {
            return [];
        }

        const groupIds = Formatter.uniqueArray(
            members.flatMap((m) => m.registrations.map((r) => r.groupId)),
        );
        const events = await Event.select()
            .where('organizationId', organizationIds)
            .where('endDate', '>', new Date())
            .where(
                await compileToSQLFilter(
                    {
                        'meta.visible': true,
                        'meta.attendanceEnabled': true,
                        // Only decides which events count for the limit. canMemberAnswer decides about each member.
                        $or: [
                            { groupIds: null },
                            { groupIds: { $in: groupIds } },
                            { groupId: { $in: groupIds } },
                            { 'meta.allowNonMembers': true },
                        ],
                    },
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
                !hasAttendanceAnswers(event) ||
                (event.startDate <= new Date() && !isAttendanceAnswerOpen(event))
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
     * Events for which a result is recorded for the member
     */
    static async getForMember(
        member: Member,
        organization: Organization,
    ): Promise<MemberAttendance[]> {
        const rows = await Attendance.select()
            .where('memberId', member.id)
            .whereNot('result', null)
            .fetch();
        if (rows.length === 0) {
            return [];
        }

        const events = await Event.select()
            .where(
                'id',
                rows.map((r) => r.eventId),
            )
            .where('organizationId', organization.id)
            .where('startDate', '<=', new Date())
            .where(
                // Without anyone present, the attendance is not recorded (anymore)
                new SQLWhereExists(
                    SQL.select()
                        .from(SQL.table(Attendance.table))
                        .where(SQL.column(Attendance.table, 'eventId'), SQL.column('events', 'id'))
                        .where(SQL.column(Attendance.table, 'result'), AttendanceResult.Present),
                ),
            )
            .orderBy('startDate', 'DESC')
            .fetch();
        const getPeriodId = await this.getPeriodIdFinder([organization.id]);
        const result: MemberAttendance[] = [];

        for (const event of events) {
            if (!this.isEnabled(event, organization) || !(await Context.auth.canReadEvent(event))) {
                continue;
            }
            const row = rows.find((r) => r.eventId === event.id)!;
            result.push(
                MemberAttendance.create({
                    id: event.id,
                    name: event.name.toString(),
                    typeId: event.typeId,
                    periodId: getPeriodId(event),
                    startDate: event.startDate,
                    endDate: event.endDate,
                    answer: row.answer,
                    result: row.result!,
                    reason: row.reason,
                }),
            );
        }
        return result;
    }

    /**
     * One page of events, last first, with the recorded results of the given members. Leaves out events that were meant
     * for none of them. Only reads what the comparison shows: this runs again for every page while someone scrolls.
     */
    static async compare(
        { memberIds, page }: CompareAttendancesRequest,
        organization: Organization,
    ): Promise<PaginatedResponse<EventAttendanceResults[], LimitedFilteredRequest>> {
        const accessibleIds = await this.getAccessibleMemberIds(memberIds, organization);
        if (accessibleIds.length === 0) {
            return new PaginatedResponse({ results: [] });
        }

        const sort = [
            { key: 'startDate', order: SortItemDirection.DESC },
            { key: 'id', order: SortItemDirection.ASC },
        ];
        // One more than asked, to know whether there is a next page. Continues after events this administrator can't
        // read: an empty page or a cursor to one of them would show that they exist.
        const batchSize = page.limit + 1;
        const events: Event[] = [];
        let pageFilter = page.pageFilter;
        let isLast = false;
        while (!isLast && events.length <= page.limit) {
            const query = await this.getComparedEventsQuery(accessibleIds, organization, [
                page.filter,
                pageFilter,
            ]);
            await applySQLSorter(query, sort, eventSorters);
            const found = await query.limit(batchSize).fetch();
            events.push(...(await this.filterReadableEvents(found, organization)));
            isLast = found.length < batchSize;
            if (!isLast) {
                pageFilter = getSortFilter(found[found.length - 1], eventSorters, sort);
            }
        }

        const shown = events.slice(0, page.limit);
        return new PaginatedResponse({
            results: await this.getResults(shown, accessibleIds),
            next:
                events.length > page.limit
                    ? new LimitedFilteredRequest({
                          filter: page.filter,
                          pageFilter: getSortFilter(shown[shown.length - 1], eventSorters, sort),
                          sort,
                          limit: page.limit,
                      })
                    : undefined,
        });
    }

    /** How often every given member was present at the events of `compare`, without members this administrator can't access. */
    static async getTotals(
        { memberIds, request }: AttendanceTotalsRequest,
        organization: Organization,
    ): Promise<AttendanceTotals[]> {
        const accessibleIds = await this.getAccessibleMemberIds(memberIds, organization);
        if (accessibleIds.length === 0) {
            return [];
        }
        const query = await this.getComparedEventsQuery(accessibleIds, organization, [
            request.filter,
        ]);
        const events = await this.filterReadableEvents(await query.fetch(), organization);
        const totals = new Map(accessibleIds.map((id) => [id, AttendanceTotals.create({ id })]));
        if (events.length === 0) {
            return [...totals.values()];
        }

        const table = Attendance.table;
        const rows = await SQL.select(
            SQL.column(table, 'memberId'),
            SQL.column(table, 'result'),
            new SQLSelectAs(new SQLCount(), new SQLAlias('data__count')),
        )
            .from(SQL.table(table))
            .where(
                SQL.column(table, 'eventId'),
                events.map((e) => e.id),
            )
            .where(SQL.column(table, 'memberId'), accessibleIds)
            .whereNot(SQL.column(table, 'result'), null)
            .groupBy(SQL.column(table, 'memberId'), SQL.column(table, 'result'))
            .fetch();

        for (const { [table]: row, data } of rows) {
            const id = row.memberId as string;
            const total = totals.get(id)!;
            const count = data.count as number;
            switch (row.result as AttendanceResult) {
                case AttendanceResult.Present:
                    total.present = count;
                    break;
                case AttendanceResult.Excused:
                    total.excused = count;
                    break;
                case AttendanceResult.Absent:
                    total.absent = count;
                    break;
            }
        }
        return [...totals.values()];
    }

    /** The events of an organization with recorded attendance for at least one of the given members. */
    private static async getComparedEventsQuery(
        memberIds: string[],
        organization: Organization,
        filters: (StamhoofdFilter | null)[],
    ) {
        const hasResult = (where: (select: ReturnType<typeof SQL.select>) => void) => {
            const select = SQL.select()
                .from(SQL.table(Attendance.table))
                .where(SQL.column(Attendance.table, 'eventId'), SQL.column('events', 'id'));
            where(select);
            return new SQLWhereExists(select);
        };
        const query = Event.select()
            .setMaxExecutionTime(15 * 1000)
            .where('organizationId', organization.id)
            .where('startDate', '<=', new Date())
            .where(
                hasResult((select) =>
                    select
                        .where(SQL.column(Attendance.table, 'memberId'), memberIds)
                        .whereNot(SQL.column(Attendance.table, 'result'), null),
                ),
            )
            .where(
                // Without anyone present, the attendance is not recorded (anymore)
                hasResult((select) =>
                    select.where(SQL.column(Attendance.table, 'result'), AttendanceResult.Present),
                ),
            );
        for (const filter of filters) {
            if (filter) {
                query.where(await compileToSQLFilter(filter, attendanceEventFilterCompilers));
            }
        }
        return query;
    }

    private static async filterReadableEvents(events: Event[], organization: Organization) {
        const readable: Event[] = [];
        for (const event of events) {
            if (this.isEnabled(event, organization) && (await Context.auth.canReadEvent(event))) {
                readable.push(event);
            }
        }
        return readable;
    }

    private static async getResults(events: Event[], memberIds: string[]) {
        const list: EventAttendanceResults[] = [];
        for (const event of events) {
            list.push(
                EventAttendanceResults.create({
                    id: event.id,
                    name: event.name.toString(),
                    startDate: event.startDate,
                    endDate: event.endDate,
                    canEdit: await Context.auth.canAccessEvent(event),
                }),
            );
        }
        const byId = new Map(list.map((e) => [e.id, e]));
        if (events.length > 0) {
            const table = Attendance.table;
            const rows = await SQL.select(
                SQL.column(table, 'eventId'),
                SQL.column(table, 'memberId'),
                SQL.column(table, 'result'),
                SQL.column(table, 'reason'),
            )
                .from(SQL.table(table))
                .where(SQL.column(table, 'eventId'), [...byId.keys()])
                .where(SQL.column(table, 'memberId'), memberIds)
                .whereNot(SQL.column(table, 'result'), null)
                .fetch();
            for (const { [table]: row } of rows) {
                const { results, reasons } = byId.get(row.eventId as string)!;
                results.set(row.memberId as string, row.result as AttendanceResult);
                if (row.reason) {
                    reasons.set(row.memberId as string, row.reason as string);
                }
            }
        }
        return list;
    }

    private static async getAccessibleMemberIds(
        memberIds: string[],
        organization: Organization,
    ): Promise<string[]> {
        if (
            memberIds.length === 0 ||
            (await Context.auth.canAccessAllMembersOfOrganization(organization.id))
        ) {
            return memberIds;
        }
        // The same access as for the attendance of one member: not through an event or waiting list
        const accessible: string[] = [];
        for (const member of await Member.getBlobByIds(...memberIds)) {
            if (await Context.auth.canAccessMemberOfOrganization(member, organization.id)) {
                accessible.push(member.id);
            }
        }
        return accessible;
    }

    // ---- Maintenance

    /**
     * Run before `other` is deleted. For the same event it keeps the best result and the last answer.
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
            const hasSameResult = !!row.result && row.result === existing.result;
            if (
                row.result &&
                (!existing.result ||
                    resultOrder.indexOf(row.result) < resultOrder.indexOf(existing.result))
            ) {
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
                if (row.reason || !existing.result) {
                    existing.reason = row.reason;
                    existing.reasonBy = row.reasonBy;
                }
            }
            if (hasSameResult && !existing.reason) {
                existing.reason = row.reason;
                existing.reasonBy = row.reasonBy;
            }
            await existing.save();
            await row.delete();
        }
    }
}
