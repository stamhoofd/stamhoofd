import { SimpleError } from '@stamhoofd/common-errors';
import { Event } from '@stamhoofd/models';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { Context } from '../helpers/Context.js';

export const createAttendancesFilter = ({ checkPermission }: { checkPermission: boolean }) =>
    createExistsFilter(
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
                    checkPermission: checkPermission ? checkEventAttendanceAccess : undefined,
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

async function checkEventAttendanceAccess(filter: unknown) {
    if (typeof filter !== 'string') {
        throw new SimpleError({
            code: 'invalid_filter',
            message: 'Filter attendances on exactly one event id',
        });
    }
    const event = await Event.getByID(filter);
    if (!event || !(await Context.auth.canReadEventAttendance(event))) {
        throw Context.auth.error();
    }
}

/**
 * The attendances of a member, for the filters of members.
 */
export const memberAttendancesFilterCompiler = createAttendancesFilter({ checkPermission: true });
