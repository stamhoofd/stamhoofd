import { Email } from '@stamhoofd/models';
import { EmailStatus } from '@stamhoofd/structures';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';
import { refreshEmailBacklogMetrics } from './email-backlog-metrics.js';

test('samples queued and sending mail from durable state, including pre-migration rows', async () => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
        await withApplicationMetrics(async (collect) => {
            const queued = new Email();
            queued.subject = null;
            queued.status = EmailStatus.Queued;
            queued.createdAt = new Date(now - 86_400_000);
            queued.queuedAt = new Date(now - 60_000);
            await queued.save();

            const sending = new Email();
            sending.subject = null;
            sending.status = EmailStatus.Sending;
            sending.sentAt = new Date(now - 120_000);
            await sending.save();

            for (const fields of [
                { status: EmailStatus.Draft },
                { status: EmailStatus.Failed },
                { status: EmailStatus.Sent },
                { status: EmailStatus.Queued, sendAsEmail: false },
                { status: EmailStatus.Sending, deletedAt: new Date(now) },
            ]) {
                const email = new Email();
                email.subject = null;
                email.queuedAt = new Date(now - 180_000);
                Object.assign(email, fields);
                await email.save();
            }

            async function backlog() {
                return Object.fromEntries(
                    (await collect())
                        .filter((metric) =>
                            metric.descriptor.name.startsWith('stamhoofd.email.queue.'),
                        )
                        .map((metric) => [metric.descriptor.name, metric.dataPoints[0]?.value]),
                );
            }

            expect(await backlog()).toEqual({});
            await refreshEmailBacklogMetrics();
            expect(await backlog()).toEqual({
                'stamhoofd.email.queue.pending.count': 2,
                'stamhoofd.email.queue.pending.oldest_age.seconds': 120,
            });

            sending.status = EmailStatus.Sent;
            await sending.save();
            expect(await backlog()).toEqual({
                'stamhoofd.email.queue.pending.count': 2,
                'stamhoofd.email.queue.pending.oldest_age.seconds': 120,
            });
            await refreshEmailBacklogMetrics();
            expect(await backlog()).toEqual({
                'stamhoofd.email.queue.pending.count': 1,
                'stamhoofd.email.queue.pending.oldest_age.seconds': 60,
            });

            clock.mockReturnValue(now + 15 * 60_000);
            expect(await backlog()).toEqual({});
            queued.status = EmailStatus.Sent;
            await queued.save();
            await refreshEmailBacklogMetrics();
            expect(await backlog()).toEqual({
                'stamhoofd.email.queue.pending.count': 0,
                'stamhoofd.email.queue.pending.oldest_age.seconds': 0,
            });
        });
    } finally {
        clock.mockRestore();
    }
});
