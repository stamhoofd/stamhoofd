import { afterEach, expect, it, vi } from 'vitest';
import { reportException, setExceptionReporter, subscribeToExceptions } from './reportException.js';
import { SimpleError } from './SimpleError.js';
import { SimpleErrors } from './SimpleErrors.js';

afterEach(() => setExceptionReporter(undefined));

it('keeps response fragments, cancelled requests and missing chunks out of browser reports', () => {
    const send = vi.fn();
    setExceptionReporter(send);
    try {
        JSON.parse('private-value');
    } catch (error) {
        void reportException('browser.session.load', error);
    }
    void reportException('browser.navigation.route', new DOMException('Cancelled', 'AbortError'));
    void reportException(
        'browser.locale.load',
        new TypeError('Failed to fetch dynamically imported module: https://example.com/private'),
    );
    expect(send).not.toHaveBeenCalled();
    const defect = new TypeError('Unexpected locale');
    void reportException('browser.locale.load', defect);
    expect(send).toHaveBeenCalledExactlyOnceWith('browser.locale.load', defect);
});

it('keeps the local subscriber active when the SDK is replaced, rejects, or filters a throw', async () => {
    const local = vi.fn();
    const first = vi.fn();
    const second = vi.fn().mockRejectedValue(new Error('delivery failed'));
    const unsubscribe = subscribeToExceptions(local);
    const boundary = 'backend.rejection';
    const error = new TypeError();
    try {
        setExceptionReporter(first);
        setExceptionReporter(second);
        const delivery = reportException(boundary, error);
        expect(local).toHaveBeenCalledWith(boundary, error);
        await delivery;
        expect(second).toHaveBeenCalledWith(boundary, error);
        expect(first).not.toHaveBeenCalled();
        await reportException(boundary, 'non-Error throw');
        expect(second).toHaveBeenCalledTimes(1);
        expect(local).toHaveBeenLastCalledWith(boundary, 'non-Error throw');
        setExceptionReporter(undefined);
        await reportException(boundary, error);
        expect(local).toHaveBeenCalledTimes(3);
    } finally {
        unsubscribe();
    }
    await reportException(boundary, error);
    expect(local).toHaveBeenCalledTimes(3);
});

it('does not inspect exceptions without an explicit sink', () => {
    const inspect = vi.fn();
    void reportException('backend.request', new Proxy(new Error(), { get: inspect }));
    expect(inspect).not.toHaveBeenCalled();
});

it('passes the call-site boundary and original error to the sink', () => {
    const send = vi.fn();
    setExceptionReporter(send);
    const error = Object.assign(
        new TypeError('canary-member', { cause: new Error('canary-key') }),
        {
            name: 'canary-name',
            stack: 'at canary-payment (https://canary.invalid/?health=canary-key:4:2)',
            request: { headers: { Authorization: 'canary-bearer' } },
            user: 'canary-email',
            attachments: ['canary-body'],
            breadcrumbs: ['canary-console'],
            release: 'canary-release',
        },
    );
    void reportException('backend.job', error);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('backend.job', error);
});

it('drops expected, malformed and non-Error input before SDK capture', () => {
    const send = vi.fn();
    setExceptionReporter(send);
    const expected = new SimpleError({
        code: 'invalid',
        message: 'canary-member',
        meta: { token: 'canary' },
    });
    for (const value of [
        expected,
        new SimpleErrors(expected),
        new SimpleErrors(),
        'canary-secret',
        null,
        new Proxy(new Error(), {
            has() {
                throw new Error('canary-transform');
            },
        }),
    ]) {
        void reportException('backend.request', value);
    }
    expect(send).not.toHaveBeenCalled();
});

it('does not propagate synchronous or asynchronous delivery failures', async () => {
    const send = vi.fn();
    setExceptionReporter(send);
    send.mockImplementationOnce(() => {
        throw new Error('canary-sink');
    });
    send.mockRejectedValueOnce(new Error('canary-rejection'));
    await reportException('backend.rejection', new Error());
    await reportException('backend.rejection', new Error());
    expect(send).toHaveBeenCalledTimes(2);
});
