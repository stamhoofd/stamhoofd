import { expect, it, vi } from 'vitest';
import { ExceptionDelivery, setFailedQuery } from './exception-event.js';

it.each([
    ['backend.migration', 'ER_DUP_ENTRY'],
    ['backend.email.delivery', 'SMTP delivery failed'],
    ['backend.renderer.prerender', 'Prerender failed'],
    ['backend.renderer.pdf', 'PDF rendering failed'],
])('omits private diagnostics from %s without losing error identity', async (boundary, message) => {
    const delivery = new ExceptionDelivery();
    const send = vi.fn().mockResolvedValue({});
    const transport = delivery.transport({ send, flush: async () => true });
    const error = new Error(
        'Rejected private-value@example.com at https://example.com/?key=private-value',
    );
    if (boundary === 'backend.migration') {
        Object.assign(error, { code: 'ER_DUP_ENTRY', sqlMessage: error.message });
    }
    const capture = () =>
        delivery.prepareExceptionEvent({
            event: { type: undefined, event_id: 'test' },
            error,
            deployment: { service: 'api' },
            boundary,
            lookup: () => undefined,
        });
    const token = capture();
    expect(token).not.toBeNull();
    await transport.send([
        { event_id: 'test', sent_at: new Date().toISOString() },
        [[{ type: 'event' }, token!]],
    ]);
    const payload = JSON.stringify(send.mock.calls);
    expect(payload).not.toContain('private-value');
    expect(payload).toContain(message);
    expect(capture()).toBeNull();
    expect(error.message).toContain('private-value');
});

it('adds the failed query to the message, without the values in the error', async () => {
    const delivery = new ExceptionDelivery();
    const send = vi.fn().mockResolvedValue({});
    const error = Object.assign(new Error("Duplicate entry 'private-value' for key 'email'"), {
        code: 'ER_QUERY_TIMEOUT',
        sql: "UPDATE `users` SET `email` = 'private-value'",
    });
    setFailedQuery(error, 'UPDATE `users` SET ?' + ' '.repeat(2000) + 'cut-off');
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
    expect(payload).toContain('ER_QUERY_TIMEOUT: UPDATE `users` SET ?');
    expect(payload).not.toContain('private-value');
    expect(payload).toContain(' ..."');
    expect(payload).not.toContain('cut-off');
});
