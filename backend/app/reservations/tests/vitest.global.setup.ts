import { TestUtils } from '@stamhoofd/test-utils';

process.env.TZ = 'UTC';

export async function setup() {
    TestUtils.globalSetup();

    const { Database } = await import('@stamhoofd/node-database');
    const { runReservationsMigrations } = await import('../src/schema.js');

    await runReservationsMigrations();
    await Database.end();
}
