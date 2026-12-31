import { ROOT_TENANT_ID } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { startPair } from './pair.js';

test.each(['autocommit', 'transaction'])(
    'both APIs return the persisted root tenant (%s)',
    async (mode) => {
        await Database.statement('CREATE TABLE test_root_bootstrap LIKE platform');
        try {
            const { a, b } = await startPair(
                new URL(`./root-bootstrap.ts?${mode}`, import.meta.url),
            );
            const first = await a.waitFor('before root insert');
            const second = await b.waitFor('before root insert');

            first.release();
            const winner = await a.waitFor('root result');
            expect(winner.data).toEqual({ id: ROOT_TENANT_ID, uri: 'bootstrap-a', saved: true });
            second.release();
            const follower = await b.waitFor('root result');
            expect(follower.data).toEqual(winner.data);
            const [rows] = await Database.select('SELECT id, uri FROM test_root_bootstrap', [], {
                nestTables: false,
            });
            expect(rows).toEqual([{ id: ROOT_TENANT_ID, uri: 'bootstrap-a' }]);
            winner.release();
            follower.release();
        } finally {
            await Database.statement('DROP TABLE test_root_bootstrap');
        }
    },
    30_000,
);
