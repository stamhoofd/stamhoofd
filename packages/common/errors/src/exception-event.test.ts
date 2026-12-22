import { expect, it, vi } from 'vitest';
import { ExceptionDelivery, exceptionMessage } from './exception-event.js';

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

it.each([
    [
        Object.assign(new Error("ENAMETOOLONG: name too long, stat '/cache/private-value'"), {
            code: 'ENAMETOOLONG',
            syscall: 'stat',
        }),
        'Prerender failed: ENAMETOOLONG (stat)',
    ],
    [
        new Error('net::ERR_NAME_NOT_RESOLVED at https://example.com/?key=private-value'),
        'Prerender failed: net::ERR_NAME_NOT_RESOLVED',
    ],
    [
        Object.assign(new Error('Navigation to private-value timed out'), { name: 'TimeoutError' }),
        'Prerender failed: TimeoutError',
    ],
    [Object.assign(new Error('private-value'), { code: 'private-value' }), 'Prerender failed'],
])('describes why a prerender failed without its URL', (error, message) => {
    expect(exceptionMessage(error, 'backend.renderer.prerender')).toBe(message);
});
