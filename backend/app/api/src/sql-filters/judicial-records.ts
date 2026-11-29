import { JudicialRecord, Member } from '@stamhoofd/models';
import type { SQLFilterDefinitions } from '@stamhoofd/node-sql';
import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createJoinedRelationFilter,
    SQL,
    SQLValueType,
} from '@stamhoofd/node-sql';
import { memberFilterCompilers } from './members.js';

/**
 * The member a record belongs to, as they are today.
 *
 * Joined on the identity hash as well as on the id: a record delivered under a former name or birth date is
 * treated as never delivered everywhere else, so it is not a row here either.
 */
export const memberJoin = SQL.join(Member.table)
    .where(SQL.column(Member.table, 'id'), SQL.column(JudicialRecord.table, 'memberId'))
    .where(
        SQL.column(Member.table, 'identityHash'),
        SQL.column(JudicialRecord.table, 'identityHash'),
    );

/** Defines how to filter judicial records in the database from StamhoofdFilter objects */
export const judicialRecordFilterCompilers = (
    organizationId: string | null = null,
): SQLFilterDefinitions =>
    new Map([
        ...baseSQLFilterCompilers,
        // A member has one record, and the rows are answered as members, so a row is known by its member
        [
            'id',
            createColumnFilter({
                expression: SQL.column(JudicialRecord.table, 'memberId'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'reviewDecision',
            createColumnFilter({
                expression: SQL.column(JudicialRecord.table, 'reviewDecision'),
                type: SQLValueType.String,
                nullable: false,
            }),
        ],
        [
            'createdAt',
            createColumnFilter({
                expression: SQL.column(JudicialRecord.table, 'createdAt'),
                type: SQLValueType.Datetime,
                nullable: false,
            }),
        ],
        [
            'reviewedAt',
            createColumnFilter({
                expression: SQL.column(JudicialRecord.table, 'reviewedAt'),
                type: SQLValueType.Datetime,
                nullable: true,
            }),
        ],
        ['member', createJoinedRelationFilter(memberJoin, memberFilterCompilers(organizationId))],
    ]);
