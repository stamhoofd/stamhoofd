import { TestUtils } from '@stamhoofd/test-utils';

process.env.TZ = 'UTC';

export async function setup() {
    TestUtils.globalSetup();

    const { endReservationsDatabase } = await import('../src/database.js');
    const { runReservationsMigrations } = await import('../src/schema.js');

    await runReservationsMigrations();
    await endReservationsDatabase();
}
