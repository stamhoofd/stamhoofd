import { ExceptionDelivery } from '@stamhoofd/common-errors';
import { expect, it, vi } from 'vitest';
import { Database } from './Database.js';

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
    expect(payload).toContain(
        'ER_NO_SUCH_TABLE: SELECT * FROM `missing_table` WHERE `email` = ? AND `name` = ?',
    );
    expect(payload).not.toContain('private-');
});
