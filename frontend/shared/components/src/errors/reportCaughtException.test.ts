import { setExceptionReporter, SimpleError } from '@stamhoofd/common-errors';
import { afterEach, expect, test, vi } from 'vitest';
import { reportCaughtException } from './reportCaughtException';

afterEach(() => {
    setExceptionReporter(undefined);
    vi.restoreAllMocks();
});

test('reports the original detached rejection and keeps the promise fulfilled', async () => {
    const sink = vi.fn();
    setExceptionReporter(sink);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('Cannot render the next view');

    await expect(Promise.reject(error).catch(reportCaughtException('browser.navigation.present'))).resolves.toBeUndefined();
    expect(sink).toHaveBeenCalledExactlyOnceWith('browser.navigation.present', error);
    expect(log).toHaveBeenCalledExactlyOnceWith(error);
});

test('keeps expected rejections local', async () => {
    const sink = vi.fn();
    setExceptionReporter(sink);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const catchFailure = reportCaughtException('browser.navigation.present');
    const errors = [
        new SimpleError({ code: 'validation_failed', message: 'Unexpected value' }),
        new DOMException('The operation was aborted', 'AbortError'),
        new SyntaxError('Invalid JSON response'),
        new TypeError('Failed to fetch dynamically imported module'),
    ];

    for (const error of errors) {
        await expect(Promise.reject(error).catch(catchFailure)).resolves.toBeUndefined();
        expect(log).toHaveBeenCalledWith(error);
    }

    expect(sink).not.toHaveBeenCalled();
});
