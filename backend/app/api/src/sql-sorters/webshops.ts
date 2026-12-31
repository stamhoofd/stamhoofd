import type { Webshop } from '@stamhoofd/models';
import type {
    SQLOrderByDirection,
    SQLSortDefinition,
    SQLSortDefinitions,
} from '@stamhoofd/node-sql';
import { SQL, SQLOrderBy } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';
import { SQLTranslatedString } from '../helpers/SQLTranslatedString.js';

export const webshopSorters: SQLSortDefinitions<Webshop> = new Map<
    string,
    SQLSortDefinition<Webshop>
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
        'name',
        {
            getValue(a) {
                return a.meta.name.toString();
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: new SQLTranslatedString(SQL.column('meta'), '$.value.name'),
                    direction,
                });
            },
        },
    ],
    [
        'createdAt',
        {
            getValue(a) {
                return Formatter.dateTimeIso(a.createdAt, 'UTC');
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('createdAt'),
                    direction,
                });
            },
        },
    ],
]);
