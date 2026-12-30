import { SimpleError } from '@stamhoofd/common-errors';
import { Event } from '@stamhoofd/models';
import type { SQLFilterCompiler, SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLValueType,
    SQLWhereSign,
} from '@stamhoofd/node-sql';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Context } from '../helpers/Context.js';
import { eventFilterCompilers } from './events.js';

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
 * event, a filter would tell something about the attendances of other events and organizations.
 */
export const memberAttendancesFilterCompiler: SQLFilterCompiler = (filter, ...args) => {
    const runner = attendancesFilterCompiler(filter, ...args);
    if (!runner) {
        return;
    }
    return async (column) => {
        await checkEventAttendanceAccess(getEventId(filter));
        return await runner(column);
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

async function checkEventAttendanceAccess(eventId: string) {
    const event = await Event.getByID(eventId);
    if (!event || !(await Context.auth.canReadEventAttendance(event))) {
        throw Context.auth.error();
    }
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
