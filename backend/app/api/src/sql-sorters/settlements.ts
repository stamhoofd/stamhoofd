import type { Settlement } from '@stamhoofd/models/models/Settlement.js';
import type {
    SQLOrderByDirection,
    SQLSortDefinition,
    SQLSortDefinitions,
} from '@stamhoofd/node-sql';
import { SQL, SQLOrderBy } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';

export const settlementSorters: SQLSortDefinitions<Settlement> = new Map<
    string,
    SQLSortDefinition<Settlement>
>([
    [
        'id',
        {
            getValue(a) {
                return a.id;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('id'),
                    direction,
                });
            },
        },
    ],
    [
        'settledAt',
        {
            getValue(a) {
                return Formatter.dateTimeIso(a.settledAt, 'UTC');
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('settledAt'),
                    direction,
                });
            },
        },
    ],
    [
        'amount',
        {
            getValue(a) {
                return a.amount;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('amount'),
                    direction,
                });
            },
        },
    ],
    [
        'unexplainedAmount',
        {
            getValue(a) {
                return a.unexplainedAmount;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('unexplainedAmount'),
                    direction,
                });
            },
        },
    ],
]);
