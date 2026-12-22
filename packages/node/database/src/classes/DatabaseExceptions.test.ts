import { ExceptionDelivery } from '@stamhoofd/common-errors';
import { expect, it, vi } from 'vitest';
import { Database } from './Database.js';

async function report(error: Error): Promise<string> {
    const delivery = new ExceptionDelivery();
    const send = vi.fn().mockResolvedValue({});
    const token = delivery.prepareExceptionEvent({
        event: { type: undefined, event_id: 'test' },
        error,
        deployment: { service: 'api' },
        boundary: 'backend.request',
        lookup: () => undefined,
    });
    await delivery
        .transport({ send, flush: async () => true })
        .send([
            { event_id: 'test', sent_at: new Date().toISOString() },
            [[{ type: 'event' }, token!]],
        ]);
    return JSON.stringify(send.mock.calls);
}

it('shows the failed query in its exception report, without values', async () => {
    const error: unknown = await Database.select(
        "SELECT * FROM `missing_table` WHERE `email` = ? AND `name` = 'private-literal'",
        ['private-value'],
    ).catch((error: unknown) => error);
    if (!(error instanceof Error)) {
        throw new Error('Expected the query to fail');
    }
    // The error itself does contain the values
    expect(error).toHaveProperty('sql', expect.stringContaining('private-value'));

    const payload = await report(error);
    expect(payload).toContain(
        'ER_NO_SUCH_TABLE: SELECT * FROM `missing_table` WHERE `email` = ? AND `name` = ?',
    );
    expect(payload).not.toContain('private-');
});

it('blames the running query when a lost connection also fails the waiting ones', async () => {
    const connection = await Database.getConnection();
    try {
        const lost = Object.assign(new Error('Connection lost'), {
            code: 'PROTOCOL_CONNECTION_LOST',
        });
        vi.spyOn(connection, 'query').mockRejectedValue(lost);
        const runFirst = async () => {
            await Database.statement('SELECT 1 FROM running', [], connection);
        };
        const runSecond = async () => {
            await Database.statement('SELECT 1 FROM waiting', [], connection);
        };
        const results = await Promise.allSettled([runFirst(), runSecond()]);
        expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);

        const payload = await report(lost);
        expect(payload).toContain('Connection lost: SELECT 1 FROM running');
        expect(payload).not.toContain('waiting');
        expect(lost.stack).toContain('runFirst');
        expect(lost.stack).not.toContain('runSecond');
    } finally {
        vi.restoreAllMocks();
        connection.release();
    }
});
