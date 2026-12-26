import { getReservationsDatabase, selectRows } from './database.js';

test('every connection skips the gap locks of MySQL and uses UTC', async () => {
    const connections = await Promise.all(
        Array.from({ length: 5 }, () =>
            getReservationsDatabase().beginTransaction(() =>
                selectRows<{ isolation: string; zone: string }>(
                    'SELECT @@transaction_isolation AS `isolation`, @@time_zone AS `zone`',
                    [],
                ),
            ),
        ),
    );

    for (const [settings] of connections) {
        expect(settings).toEqual({ isolation: 'READ-COMMITTED', zone: '+00:00' });
    }
});
