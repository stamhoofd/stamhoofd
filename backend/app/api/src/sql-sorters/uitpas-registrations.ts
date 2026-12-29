import type { SQLOrderByDirection, SQLSortDefinitions } from '@stamhoofd/node-sql';
import { SQL, SQLOrderBy } from '@stamhoofd/node-sql';
import type { UitpasRegistration } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { Formatter } from '@stamhoofd/utility';

/**
 * The query should also join the orders
 */
export const uitpasRegistrationSorters: SQLSortDefinitions<UitpasRegistration> = new Map([
    [
        'id',
        {
            getValue: (a) => a.id,
            toSQL: (direction: SQLOrderByDirection) =>
                new SQLOrderBy({ column: SQL.column('webshop_uitpas_numbers', 'id'), direction }),
        },
    ],
    [
        'uitpasNumber',
        {
            getValue: (a) => a.uitpasNumber,
            toSQL: (direction: SQLOrderByDirection) =>
                new SQLOrderBy({
                    column: SQL.column('webshop_uitpas_numbers', 'uitpasNumber'),
                    direction,
                }),
        },
    ],
    [
        'orderedAt',
        {
            getValue: (a) => Formatter.dateTimeIso(a.orderedAt, 'UTC'),
            toSQL: (direction: SQLOrderByDirection) =>
                new SQLOrderBy({ column: SQL.column('webshop_orders', 'createdAt'), direction }),
        },
    ],
]);
