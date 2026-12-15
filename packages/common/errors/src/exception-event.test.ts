import { expect, it, vi } from 'vitest';
import { ExceptionDelivery } from './exception-event.js';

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
