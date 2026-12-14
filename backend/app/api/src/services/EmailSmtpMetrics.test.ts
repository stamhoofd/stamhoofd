import { logs } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { Email, EmailMocker } from '@stamhoofd/email';
import { TestUtils } from '@stamhoofd/test-utils';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';

test('counts every SMTP attempt and reports each final result on its actual transport', async ({
    onTestFinished,
}) => {
    const emit = vi.fn<(record: LogRecord) => void>();
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit, enabled: () => true }) });
    onTestFinished(() => logs.disable());
    TestUtils.setEnvironment('WHITELISTED_EMAIL_DESTINATIONS', ['*@example.com']);
    TestUtils.setEnvironment('TRANSACTIONAL_WHITELIST', ['*']);
    const failure = new Error('private SMTP failure');
    const { broadcast, transactional } = EmailMocker;

    /** Resolve with the final callback result, including a failure or whitelist skip. */
    function send(type?: 'transactional', recipient = 'recipient@example.com'): Promise<unknown> {
        return new Promise<unknown>((callback) => {
            Email.send({
                from: { email: 'sender@example.com' },
                to: [{ email: recipient }],
                subject: 'Mail metrics test',
                text: 'Hello',
                type,
                callback,
            });
        });
    }

    await withApplicationMetrics(async (collect) => {
        expect(await send('transactional')).toBeNull();
        expect(await send()).toBeNull();

        transactional.failNext(failure);
        transactional.failNext(failure);
        expect(await send('transactional')).toBeNull();

        broadcast.failNext(failure);
        broadcast.failNext(failure);
        broadcast.failNext(failure);
        expect(await send()).toBe(failure);

        expect(await send(undefined, 'blocked@example.org')).toMatchObject({
            code: 'email_skipped_whitelist',
        });
        await Email.wait();

        expect(transactional.failedEmails).toHaveLength(2);
        expect(broadcast.failedEmails).toHaveLength(3);
        const records = emit.mock.calls.map(([record]) => record);
        expect(
            records
                .filter((record) => record.body === 'Email sent')
                .map((record) => record.attributes?.type),
        ).toEqual(['transactional', 'broadcast', 'broadcast']);
        expect(
            records.find((record) => record.eventName === 'email.delivery.failed')?.attributes
                ?.type,
        ).toBe('broadcast');
        const points = (await collect())
            .filter((metric) => metric.descriptor.name.startsWith('stamhoofd.email.smtp.'))
            .flatMap(({ descriptor, dataPoints }) =>
                dataPoints.map(({ attributes, value }) => ({
                    name: descriptor.name,
                    attributes,
                    value,
                })),
            );
        expect(points).toHaveLength(7);
        expect(points).toEqual(
            expect.arrayContaining([
                {
                    name: 'stamhoofd.email.smtp.attempts',
                    attributes: { transport: 'transactional', outcome: 'accepted' },
                    value: 1,
                },
                {
                    name: 'stamhoofd.email.smtp.attempts',
                    attributes: { transport: 'transactional', outcome: 'failed' },
                    value: 2,
                },
                {
                    name: 'stamhoofd.email.smtp.attempts',
                    attributes: { transport: 'broadcast', outcome: 'accepted' },
                    value: 2,
                },
                {
                    name: 'stamhoofd.email.smtp.attempts',
                    attributes: { transport: 'broadcast', outcome: 'failed' },
                    value: 3,
                },
                {
                    name: 'stamhoofd.email.smtp.accepted',
                    attributes: { transport: 'transactional' },
                    value: 1,
                },
                {
                    name: 'stamhoofd.email.smtp.accepted',
                    attributes: { transport: 'broadcast' },
                    value: 2,
                },
                {
                    name: 'stamhoofd.email.smtp.retries_exhausted',
                    attributes: { transport: 'broadcast' },
                    value: 1,
                },
            ]),
        );
    });
});
