import {
    baseSQLFilterCompilers,
    createColumnFilter,
    createInSubqueryFilter,
} from '../../src/filters/SQLFilter.js';
import { SQLValueType } from '../../src/filters/SQLFilterTypes.js';
import { SQL } from '../../src/SQL.js';
import { testMatch, testSelect } from '../utils/index.js';

describe('Relations with a subquery that does not depend on the outer row', () => {
    const filters = new Map([
        ...baseSQLFilterCompilers,
        [
            'users',
            createInSubqueryFilter(
                SQL.column('id'),
                SQL.select(SQL.column('u', 'testId')).from('users', 'u'),
                new Map([
                    ...baseSQLFilterCompilers,
                    [
                        'email',
                        createColumnFilter({
                            expression: SQL.column('u', 'email'),
                            type: SQLValueType.String,
                            nullable: false,
                        }),
                    ],
                ]),
            ),
        ],
    ]);

    it('selects the matching values', async () => {
        await testSelect({
            filter: { users: { $elemMatch: { email: 'a' } } },
            filters,
            query: {
                query: 'SELECT `test_table`.* FROM `test_table` WHERE `test_table`.`id` IS NOT NULL AND `test_table`.`id` IN (SELECT * FROM (SELECT DISTINCT * FROM (SELECT `u`.`testId` FROM `users` `u` WHERE `u`.`email` = ?) `matches`) `distinctMatches`)',
                params: ['a'],
            },
        });
    });

    it('can be negated', async () => {
        await testSelect({
            filter: { $not: { users: { $elemMatch: { email: 'a' } } } },
            filters,
            query: {
                query: 'SELECT `test_table`.* FROM `test_table` WHERE NOT (`test_table`.`id` IS NOT NULL AND `test_table`.`id` IN (SELECT * FROM (SELECT DISTINCT * FROM (SELECT `u`.`testId` FROM `users` `u` WHERE `u`.`email` = ?) `matches`) `distinctMatches`))',
                params: ['a'],
            },
        });
    });

    it('is not left out when the filter on the relation is always true', async () => {
        await testSelect({
            filter: { users: { $elemMatch: { email: { $gte: null } } } },
            filters,
            query: {
                query: 'SELECT `test_table`.* FROM `test_table` WHERE `test_table`.`id` IS NOT NULL AND `test_table`.`id` IN (SELECT * FROM (SELECT DISTINCT * FROM (SELECT `u`.`testId` FROM `users` `u`) `matches`) `distinctMatches`)',
                params: [],
            },
        });
    });

    it('never matches when the filter on the relation is always false', async () => {
        await testSelect({
            filter: { users: { $elemMatch: { email: { $in: [] } } } },
            filters,
            query: { query: '', params: [] },
        });
        await testSelect({
            filter: { $not: { users: { $elemMatch: { email: { $in: [] } } } } },
            filters,
            query: { query: 'SELECT `test_table`.* FROM `test_table`', params: [] },
        });
    });

    describe('in MySQL', () => {
        const filters = new Map([
            ...baseSQLFilterCompilers,
            [
                'values',
                createInSubqueryFilter(
                    SQL.column('id'),
                    SQL.select(SQL.column('values', 'value')).from(
                        SQL.jsonTable(SQL.scalar('["a","b","b"]'), 'values').addColumn(
                            'value',
                            'TEXT',
                            '$',
                        ),
                    ),
                    new Map([
                        ...baseSQLFilterCompilers,
                        [
                            'value',
                            createColumnFilter({
                                expression: SQL.column('values', 'value'),
                                type: SQLValueType.String,
                                nullable: false,
                            }),
                        ],
                    ]),
                ),
            ],
        ]);
        const matches = { values: { $elemMatch: { value: 'b' } } };
        const matchesNothing = { values: { $elemMatch: { value: 'c' } } };

        it('matches a value of the subquery', async () => {
            await testMatch({
                tableDefinition: { id: { type: 'varchar' } },
                rows: [{ id: 'b' }],
                filters,
                doMatch: [matches, { $not: matchesNothing }],
                doNotMatch: [matchesNothing, { $not: matches }],
            });
        });

        it.each(['a', null])('does not match %s, but does when negated', async (id) => {
            await testMatch({
                tableDefinition: { id: { type: 'varchar', nullable: true } },
                rows: [{ id }],
                filters,
                doMatch: [{ $not: matches }, { $not: matchesNothing }],
                doNotMatch: [matches, matchesNothing],
            });
        });
    });
});
