import type { User } from '@stamhoofd/models';
import type {
    SQLOrderByDirection,
    SQLSortDefinition,
    SQLSortDefinitions,
} from '@stamhoofd/node-sql';
import { SQL, SQLOrderBy } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';

export const userAccountSorters: SQLSortDefinitions<User> = new Map<
    string,
    SQLSortDefinition<User>
>([
    [
        'id',
        {
            getValue(a) {
                return a.id;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('users', 'id'),
                    direction,
                });
            },
        },
    ],
    [
        'firstName',
        {
            getValue(a) {
                return a.firstName;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('users', 'firstName'),
                    direction,
                });
            },
        },
    ],
    [
        'lastName',
        {
            getValue(a) {
                return a.lastName;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('users', 'lastName'),
                    direction,
                });
            },
        },
    ],
    [
        'email',
        {
            getValue(a) {
                return a.email;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('users', 'email'),
                    direction,
                });
            },
        },
    ],
    [
        'lastActiveAt',
        {
            getValue(a) {
                return a.lastActiveAt ? Formatter.dateTimeIso(a.lastActiveAt, 'UTC') : null;
            },
            toSQL: (direction: SQLOrderByDirection): SQLOrderBy => {
                return new SQLOrderBy({
                    column: SQL.column('users', 'lastActiveAt'),
                    direction,
                });
            },
        },
    ],
]);
