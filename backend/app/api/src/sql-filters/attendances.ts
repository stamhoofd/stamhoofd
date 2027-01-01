import { SimpleError } from '@stamhoofd/common-errors';
import { Event } from '@stamhoofd/models';
import type { SQLFilterCompiler, SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    compileToSQLFilter,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLValueType,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { getMemberScopeFilter } from '../endpoints/global/members/helpers/getMemberScopeFilter.js';
import { Context } from '../helpers/Context.js';
import { eventFilterCompilers } from './events.js';
import { memberFilterCompilers } from './members.js';

/**
 * Internal filter without permission checks. Use memberAttendancesFilterCompiler for filters of users.
 */
export const attendancesFilterCompiler = createExistsFilter(
    SQL.select()
        .from(SQL.table('attendances'))
        .where(SQL.column('attendances', 'memberId'), SQL.column('members', 'id')),
    new Map([
        ...baseSQLFilterCompilers,
        [
            'eventId',
            createColumnFilter({
                expression: SQL.column('attendances', 'eventId'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'answer',
            createColumnFilter({
                expression: SQL.column('attendances', 'answer'),
                type: SQLValueType.String,
                nullable: true,
            }),
        ],
        [
            'result',
            createColumnFilter({
                expression: SQL.column('attendances', 'result'),
                type: SQLValueType.String,
                nullable: true,
            }),
        ],
    ]),
);

/**
 * The attendances of a member, for the filters of members. Always for one event that the user can access: without an
 * event, a filter would tell something about the attendances of other events and organizations. Members of whom the user
 * can't see the attendance never match.
 */
export const memberAttendancesFilterCompiler: SQLFilterCompiler = (filter, ...args) => {
    const runner = attendancesFilterCompiler(filter, ...args);
    if (!runner) {
        return;
    }
    return async (column) => {
        const { organizationId } = await getAccessibleEvent(getEventId(filter));
        const where = await runner(column);
        if (await Context.auth.canAccessAllMembersOfOrganization(organizationId)) {
            return where;
        }
        const scope = await getMemberScopeFilter(undefined, {
            includeWaitingLists: false,
            organization: await Context.auth.getOrganization(organizationId),
        });
        return scope
            ? where.and(await compileToSQLFilter(scope, memberFilterCompilers(organizationId)))
            : where;
    };
};

function getEventId(filter: StamhoofdFilter) {
    const match =
        filter && typeof filter === 'object' && '$elemMatch' in filter ? filter.$elemMatch : null;
    const eventId = match && typeof match === 'object' && 'eventId' in match ? match.eventId : null;
    if (typeof eventId !== 'string') {
        throw new SimpleError({
            code: 'invalid_filter',
            message: 'Filter attendances on exactly one event id',
        });
    }
    return eventId;
}

async function getAccessibleEvent(eventId: string) {
    const event = await Event.getByID(eventId);
    if (
        !event?.organizationId ||
        // The members are those of the organization of the request
        (Context.organization && Context.organization.id !== event.organizationId) ||
        !(await Context.auth.canReadEventAttendance(event))
    ) {
        throw Context.auth.error();
    }
    return { organizationId: event.organizationId };
}

const periodFilterCompiler = createExistsFilter(
    SQL.select()
        .from(SQL.table('registration_periods'))
        .where(
            SQL.column('registration_periods', 'startDate'),
            SQLWhereSign.LessEqual,
            SQL.column('events', 'startDate'),
        )
        .where(
            SQL.column('registration_periods', 'endDate'),
            SQLWhereSign.GreaterEqual,
            SQL.column('events', 'startDate'),
        ),
    new Map([
        ...baseSQLFilterCompilers,
        [
            'id',
            createColumnFilter({
                expression: SQL.column('registration_periods', 'id'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
    ]),
);

const eventPeriodFilterCompiler: SQLFilterCompiler = (filter, ...args) =>
    periodFilterCompiler({ id: filter } as StamhoofdFilter, ...args);

/** Filters on events, also on `periodId`: the period that contains the start of the event. */
export const attendanceEventFilterCompilers: SQLFilterDefinitions = new Map([
    ...eventFilterCompilers,
    ['periodId', eventPeriodFilterCompiler],
]);
