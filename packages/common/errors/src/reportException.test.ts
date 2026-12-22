import { createNoopLogger, SeverityNumber } from '@opentelemetry/api';
import type { Logger } from '@opentelemetry/api';
import { afterEach, expect, expectTypeOf, it, vi } from 'vitest';
import { reportException, setExceptionReporter, subscribeToExceptions } from './reportException.js';
import type { ReportExceptionOptions } from './reportException.js';
import { setFailedQuery } from './exception-event.js';
import { SimpleError } from './SimpleError.js';
import { SimpleErrors } from './SimpleErrors.js';

const logger = createNoopLogger();

afterEach(() => setExceptionReporter(undefined));

it('allows fatal reports but excludes warnings from the reporting API', () => {
    expectTypeOf<SeverityNumber.WARN>().not.toExtend<ReportExceptionOptions['severityNumber']>();
    const logger = { emit: vi.fn<Logger['emit']>(), enabled: () => true };
    void reportException({
        error: new Error(),
        boundary: 'backend.uncaught',
        logger,
        severityNumber: SeverityNumber.FATAL,
    });
    expect(logger.emit.mock.calls[0][0].severityNumber).toBe(SeverityNumber.FATAL);
});

it('keeps response fragments, cancelled requests and missing chunks out of browser reports', () => {
    const send = vi.fn();
    setExceptionReporter(send);
    try {
        JSON.parse('private-value');
    } catch (error) {
        void reportException({ boundary: 'browser.session.load', error, logger });
    }
    void reportException({
        boundary: 'browser.navigation.route',
        logger,
        error: new DOMException('Cancelled', 'AbortError'),
    });
    void reportException({
        boundary: 'browser.locale.load',
        logger,
        error: new TypeError(
            'Failed to fetch dynamically imported module: https://example.com/private',
        ),
    });
    expect(send).not.toHaveBeenCalled();
    const defect = new TypeError('Unexpected locale');
    void reportException({ boundary: 'browser.locale.load', error: defect, logger });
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
        const delivery = reportException({ boundary, error, logger });
        expect(local).toHaveBeenCalledWith(boundary, error);
        await delivery;
        expect(second).toHaveBeenCalledWith(boundary, error);
        expect(first).not.toHaveBeenCalled();
        await reportException({ boundary, error: 'non-Error throw', logger });
        expect(second).toHaveBeenCalledTimes(1);
        expect(local).toHaveBeenLastCalledWith(boundary, 'non-Error throw');
        setExceptionReporter(undefined);
        await reportException({ boundary, error, logger });
        expect(local).toHaveBeenCalledTimes(3);
    } finally {
        unsubscribe();
    }
    await reportException({ boundary, error, logger });
    expect(local).toHaveBeenCalledTimes(3);
});

it('does not inspect exceptions without an explicit sink', () => {
    const inspect = vi.fn();
    void reportException({
        boundary: 'backend.request',
        logger,
        error: new Proxy(new Error(), { get: inspect }),
    });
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
    void reportException({ boundary: 'backend.job', error, logger });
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
        void reportException({ boundary: 'backend.request', error: value, logger });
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
    await reportException({ boundary: 'backend.rejection', error: new Error(), logger });
    await reportException({ boundary: 'backend.rejection', error: new Error(), logger });
    expect(send).toHaveBeenCalledTimes(2);
});

it('logs a fatal escalation and flushes the original capture without sending it twice', async () => {
    const logger = { emit: vi.fn<Logger['emit']>(), enabled: () => true };
    const capture = vi.fn(() => 'original-id');
    const flush = vi.fn().mockResolvedValue(true);
    setExceptionReporter(capture, flush);
    const error = new Error('550 rejected <private@example.com>');
    void reportException({ error, logger, boundary: 'backend.email.delivery' });
    await reportException({
        error,
        logger,
        boundary: 'backend.uncaught',
        severityNumber: SeverityNumber.FATAL,
    });
    expect(capture).toHaveBeenCalledOnce();
    expect(flush).toHaveBeenLastCalledWith('backend.uncaught', SeverityNumber.FATAL);
    expect(logger.emit).toHaveBeenCalledTimes(2);
    expect(logger.emit.mock.calls[1][0]).toMatchObject({
        severityNumber: SeverityNumber.FATAL,
        attributes: { 'exception.event_id': 'original-id' },
    });
    // The later boundary has no fixed message, but the report was sent with one.
    expect(
        logger.emit.mock.calls.map(([record]) => record.attributes?.['exception.message']),
    ).toEqual(['SMTP delivery failed', 'SMTP delivery failed']);
});

it('does not let a broken logger interrupt error recovery', () => {
    const logger = {
        enabled: () => {
            throw new Error('Logger unavailable');
        },
        emit: vi.fn(),
    };
    expect(() =>
        reportException({ error: new Error(), boundary: 'backend.request', logger }),
    ).not.toThrow();
});

it('logs once with the capture ID and protects derived fields from untyped callers', async () => {
    const logger = { emit: vi.fn<Logger['emit']>(), enabled: () => true };
    const error = new TypeError('private-canary');
    const boundary = 'backend.cron.execute';
    const capture = vi.fn(() => 'capture-id');
    setExceptionReporter(capture);
    await reportException({
        logger,
        error,
        boundary,
        eventName: 'worker.failed',
        body: 'Worker failed',
        attributes: {
            worker: 'sync',
            // @ts-expect-error The event ID belongs to the SDK.
            'exception.event_id': 'spoofed',
            // @ts-expect-error The boundary comes from the capture site.
            'exception.boundary': 'spoofed',
            // @ts-expect-error The event name belongs on the record.
            'event.name': 'spoofed',
        },
    });
    void reportException({ logger, error, boundary });
    expect(capture).toHaveBeenCalledExactlyOnceWith(boundary, error);
    expect(logger.emit).toHaveBeenCalledExactlyOnceWith({
        eventName: 'worker.failed',
        severityNumber: SeverityNumber.ERROR,
        body: 'Worker failed',
        attributes: {
            worker: 'sync',
            'exception.boundary': boundary,
            'exception.type': 'TypeError',
            'exception.message': 'private-canary',
            'exception.event_id': 'capture-id',
        },
    });
});

it('logs unexpected failures without an SDK, excluding filtered reports', () => {
    const logger = { emit: vi.fn<Logger['emit']>(), enabled: () => true };
    const boundary = 'backend.request';
    void reportException({ logger, boundary, error: new SimpleErrors() });
    void reportException({ logger, boundary, error: 'private' });
    void reportException({ logger, boundary: 'browser.form', error: new SyntaxError() });
    void reportException({ logger, boundary, error: new Error('Missing session') });
    expect(logger.emit).toHaveBeenCalledExactlyOnceWith({
        eventName: 'exception.reported',
        severityNumber: SeverityNumber.ERROR,
        attributes: {
            'exception.boundary': boundary,
            'exception.type': 'Error',
            'exception.message': 'Missing session',
        },
    });
});

it('logs the same message as the exception report, without values of a query or addresses', () => {
    const logger = { emit: vi.fn<Logger['emit']>(), enabled: () => true };
    const duplicate = Object.assign(new Error("Duplicate entry 'private' for key 'email'"), {
        code: 'ER_DUP_ENTRY',
        sql: "INSERT INTO users SET email = 'private'",
    });
    setFailedQuery(duplicate, 'INSERT INTO users SET email = ?');
    const unreadable = Object.defineProperty(new Error(), 'message', {
        get() {
            throw new Error('Unreadable');
        },
    });
    void reportException({ logger, boundary: 'backend.request', error: duplicate });
    void reportException({
        logger,
        boundary: 'backend.email.delivery',
        error: new Error('private'),
    });
    void reportException({ logger, boundary: 'backend.request', error: unreadable });
    expect(
        logger.emit.mock.calls.map(([record]) => record.attributes?.['exception.message']),
    ).toEqual(['ER_DUP_ENTRY: INSERT INTO users SET email = ?', 'SMTP delivery failed', undefined]);
});
