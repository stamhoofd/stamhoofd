import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import { JudicialRecord, Member } from '@stamhoofd/models';
import type {
    SQLOrderByDirection,
    SQLSortDefinition,
    SQLSortDefinitions,
} from '@stamhoofd/node-sql';
import { SQL, SQLOrderBy } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';
import { memberJoin } from '../sql-filters/judicial-records.js';

function createRecordColumnSorter(
    columnName: string,
    getValue: (value: unknown) => string | null = (value) => value as string,
): SQLSortDefinition<SQLResultNamespacedRow> {
    return {
        getValue(row) {
            return getValue(row[JudicialRecord.table][columnName]);
        },
        toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
            return new SQLOrderBy({
                column: SQL.column(JudicialRecord.table, columnName),
                direction,
            });
        },
    };
}

function createMemberColumnSorter(columnName: string): SQLSortDefinition<SQLResultNamespacedRow> {
    return {
        getValue(row) {
            return row[Member.table][columnName] as string;
        },
        toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
            return new SQLOrderBy({
                column: SQL.column(Member.table, columnName),
                direction,
            });
        },
        join: memberJoin,
        select: [SQL.column(Member.table, columnName)],
    };
}

function formatDate(value: unknown): string | null {
    return value === null ? null : Formatter.dateTimeIso(value as Date, 'UTC');
}

export const judicialRecordSorters: SQLSortDefinitions<SQLResultNamespacedRow> = new Map<
    string,
    SQLSortDefinition<SQLResultNamespacedRow>
>([
    // The same column the `id` filter reads, which is what paging filters on
    ['id', createRecordColumnSorter('memberId')],
    ['reviewDecision', createRecordColumnSorter('reviewDecision')],
    ['createdAt', createRecordColumnSorter('createdAt', formatDate)],
    ['reviewedAt', createRecordColumnSorter('reviewedAt', formatDate)],
    ['member.firstName', createMemberColumnSorter('firstName')],
    ['member.lastName', createMemberColumnSorter('lastName')],
]);
