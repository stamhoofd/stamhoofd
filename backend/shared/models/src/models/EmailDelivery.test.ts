import { setExceptionReporter } from '@stamhoofd/common-errors';
import { Email, EmailMocker } from '@stamhoofd/email';
import { TestUtils } from '@stamhoofd/test-utils';

test.each([true, false])(
    'reports SMTP failure only if broadcast fallback fails (%s)',
    async (fallbackFails) => {
        TestUtils.setEnvironment('WHITELISTED_EMAIL_DESTINATIONS', ['*']);
        TestUtils.setEnvironment('TRANSACTIONAL_WHITELIST', ['*']);
        const report = vi.fn<(boundary: string, error: Error) => void>();
        const callback = vi.fn<(error: unknown) => void>();
        const finalError = new Error('Final SMTP failure');
        EmailMocker.transactional.failNext(new Error('First SMTP failure'));
        EmailMocker.transactional.failNext(new Error('Second SMTP failure'));
        if (fallbackFails) EmailMocker.broadcast.failNext(finalError);

        setExceptionReporter(report);
        try {
            await new Promise<unknown>((resolve) => {
                callback.mockImplementation(resolve);
                Email.send({
                    from: { email: 'sender@example.com' },
                    to: [{ email: 'recipient@example.com' }],
                    subject: 'Test delivery',
                    type: 'transactional',
                    callback,
                });
            });
            expect(await EmailMocker.transactional.getFailedCount()).toBe(2);
            expect(await EmailMocker.broadcast.getFailedCount()).toBe(fallbackFails ? 1 : 0);
            expect(callback).toHaveBeenCalledExactlyOnceWith(fallbackFails ? finalError : null);
            if (fallbackFails) {
                expect(report).toHaveBeenCalledExactlyOnceWith(
                    'backend.email.delivery',
                    finalError,
                );
                expect(report.mock.calls[0][1]).toBe(finalError);
            } else {
                expect(report).not.toHaveBeenCalled();
            }
        } finally {
            setExceptionReporter(undefined);
        }
    },
);
