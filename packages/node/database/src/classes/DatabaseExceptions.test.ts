import { ExceptionDelivery } from '@stamhoofd/common-errors';
import { expect, it, vi } from 'vitest';
import { Database } from './Database.js';
import { DatabaseError } from './DatabaseError.js';

async function failure(run: Promise<unknown>): Promise<Error> {
    const error: unknown = await run.catch((error: unknown) => error);
    if (!(error instanceof Error)) {
        throw new Error('Expected the query to fail');
    }
    return error;
}

it('reports the failed query without values', async () => {
    const error = await failure(
        Database.select(
            "SELECT * FROM `missing_table` WHERE `email` = ? AND `name` = 'private-literal'",
            ['private-value'],
        ),
    );
    const message =
        'ER_NO_SUCH_TABLE: SELECT * FROM `missing_table` WHERE `email` = ? AND `name` = ?';
    expect(error).toMatchObject({ message, code: 'ER_NO_SUCH_TABLE' });
    // The original error does contain the values
    expect(error.cause).toHaveProperty('sql', expect.stringContaining('private-value'));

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
    const payload = JSON.stringify(send.mock.calls);
    expect(payload).toContain(message);
    expect(payload).not.toContain('private-');
});

it('gives every query its own error when they fail together on a lost connection', async () => {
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
        const [first, second] = await Promise.all([failure(runFirst()), failure(runSecond())]);
        expect(first.message).toBe('PROTOCOL_CONNECTION_LOST: SELECT 1 FROM running');
        expect(first.stack).toContain('runFirst');
        expect(second.message).toBe('PROTOCOL_CONNECTION_LOST: SELECT 1 FROM waiting');
        expect(second.stack).toContain('runSecond');
    } finally {
        vi.restoreAllMocks();
        connection.release();
    }
});

it('shortens long queries', () => {
    const { message } = new DatabaseError(
        'SELECT 1' + ' '.repeat(2000) + 'cut-off',
        new Error('Connection closed'),
    );
    expect(message).toMatch(/^Connection closed: SELECT 1 +\.\.\.$/);
});

it('leaves out the message of a MySQL error without a known code', () => {
    const cause = Object.assign(new Error('private-value'), { sqlMessage: 'private-value' });
    expect(new DatabaseError('SELECT 1', cause).message).toBe(
        'Database operation failed: SELECT 1',
    );
});
