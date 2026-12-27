import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createExistsFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { createAttendancesFilter } from './attendances.js';
import { trackedBirthYear } from './members.js';
import { baseGroupRelationFilterCompilers } from './shared/GroupRelationFilterCompilers.js';

/**
 * Compiles getEventAudienceFilter for the members table without checking access to its groups. Never use it for a filter
 * that comes from a request.
 */
export const internalAudienceFilterCompilers: SQLFilterDefinitions = new Map([
    ...baseSQLFilterCompilers,
    [
        'id',
        createColumnFilter({
            expression: SQL.column('members', 'id'),
            type: SQLValueType.String,
            nullable: false,
        }),
    ],
    [
        'birthYear',
        createColumnFilter({
            expression: trackedBirthYear,
            type: SQLValueType.Number,
            nullable: true,
        }),
    ],
    ['attendances', createAttendancesFilter({ checkPermission: false })],
    [
        'registrations',
        createExistsFilter(
            SQL.select()
                .from(SQL.table('registrations'))
                .join(
                    SQL.join(SQL.table('groups')).where(
                        SQL.column('groups', 'id'),
                        SQL.column('registrations', 'groupId'),
                    ),
                )
                .where(SQL.column('registrations', 'memberId'), SQL.column('members', 'id'))
                .whereNot(SQL.column('registrations', 'registeredAt'), null)
                .where(SQL.column('registrations', 'deactivatedAt'), null)
                .where(SQL.column('groups', 'deletedAt'), null),
            new Map([
                ...baseSQLFilterCompilers,
                ...(['organizationId', 'periodId', 'groupId'] as const).map(
                    (key) =>
                        [
                            key,
                            createColumnFilter({
                                expression: SQL.column('registrations', key),
                                type: SQLValueType.String,
                                nullable: false,
                            }),
                        ] as const,
                ),
                ['group', baseGroupRelationFilterCompilers],
            ]),
        ),
    ],
]);
