import { Email, EmailMocker } from '@stamhoofd/email';
import { TestUtils } from '@stamhoofd/test-utils';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';

test('counts SMTP acceptance and exhaustion once using the final transport', async () => {
    TestUtils.setEnvironment('WHITELISTED_EMAIL_DESTINATIONS', ['*@example.com']);
    TestUtils.setEnvironment('TRANSACTIONAL_WHITELIST', ['*']);
    const failure = new Error('private SMTP failure');
    const { broadcast, transactional } = EmailMocker;

    function send(type?: 'transactional', recipient = 'recipient@example.com') {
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
        const points = (await collect())
            .filter((metric) => metric.descriptor.name.startsWith('stamhoofd.email.smtp.'))
            .flatMap(({ descriptor, dataPoints }) =>
                dataPoints.map(({ attributes, value }) => ({
                    name: descriptor.name,
                    attributes,
                    value,
                })),
            );
        expect(points).toHaveLength(3);
        expect(points).toEqual(
            expect.arrayContaining([
                {
                    name: 'stamhoofd.email.smtp.accepted',
                    attributes: { transport: 'transactional' },
                    value: 1,
                },
                {
                    name: 'stamhoofd.email.smtp.accepted',
                    attributes: { transport: 'broadcast' },
                    value: 1,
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
