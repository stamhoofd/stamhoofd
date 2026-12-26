import { Database } from '@stamhoofd/node-database';

test('every connection skips the gap locks of MySQL and uses UTC', async () => {
    const connections = await Promise.all(
        Array.from({ length: 5 }, () =>
            Database.instance.beginTransaction(() =>
                Database.instance.select(
                    'SELECT @@transaction_isolation AS `isolation`, @@time_zone AS `zone`',
                    [],
                    { nestTables: false },
                ),
            ),
        ),
    );

    for (const [[settings]] of connections) {
        expect(settings).toEqual({ isolation: 'READ-COMMITTED', zone: '+00:00' });
    }
});
