import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import type { Message } from '@aws-sdk/client-sqs';
import { DataPointType } from '@opentelemetry/sdk-metrics';
import { setExceptionReporter, SimpleError } from '@stamhoofd/common-errors';
import { Organization } from '@stamhoofd/models';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';
import { readFromQueue } from './amazon-ses.js';

it('counts parse and handler failures after acknowledgement and continues to the next message', async () => {
    const unexpected = new Error('private handler failure');
    const expected = new SimpleError({ code: 'rejected', message: 'Expected handler refusal' });
    const deleteError = new Error('private acknowledgement failure');
    const receiveError = new Error('private receive failure');
    const report = vi.fn<(boundary: string, error: Error) => void>();
    const wrap = (notification: object) =>
        JSON.stringify({ Message: JSON.stringify(notification) });
    const bounce = { bounce: { bounceType: 'Permanent', bouncedRecipients: [] } };
    const complaint = { complaint: { complainedRecipients: [] } };
    let messages: Message[] = [
        { ReceiptHandle: 'parse-error', Body: 'not-json' },
        { ReceiptHandle: 'invalid-inner-json', Body: JSON.stringify({ Message: 'not-json' }) },
        {
            ReceiptHandle: 'non-string-message',
            Body: JSON.stringify({ Message: [JSON.stringify({ ...complaint, mail: {} })] }),
        },
        {
            ReceiptHandle: 'handler-error',
            Body: wrap({ ...complaint, mail: { source: 'example' } }),
        },
        {
            ReceiptHandle: 'expected-error',
            Body: wrap({ ...complaint, mail: { source: 'example' } }),
        },
        { Body: 'not-json' },
        { ReceiptHandle: 'ok-bounce', Body: wrap({ ...bounce, mail: {} }) },
        { ReceiptHandle: 'ok-complaint', Body: wrap({ ...complaint, mail: {} }) },
    ];
    const client: {
        send(command: ReceiveMessageCommand | DeleteMessageCommand): Promise<unknown>;
    } = SQSClient.prototype;
    const send = vi.spyOn(client, 'send').mockImplementation(async (command) => {
        if (command instanceof DeleteMessageCommand) {
            if (command.input.ReceiptHandle === 'delete-fails') {
                throw deleteError;
            }
            return {};
        }
        return { Messages: messages };
    });
    const getByEmail = vi
        .spyOn(Organization, 'getByEmail')
        .mockRejectedValueOnce(unexpected)
        .mockRejectedValueOnce(expected);
    setExceptionReporter(report);
    vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, environment: 'test' });
    try {
        await withApplicationMetrics(async (collect) => {
            await expect(readFromQueue('complaint', 'private-queue-url')).resolves.toBe(8);
            expect(report.mock.calls).toEqual([['backend.ses.notification', unexpected]]);
            const firstHandlerDelete = send.mock.calls.findIndex(
                ([command]) =>
                    command instanceof DeleteMessageCommand &&
                    command.input.ReceiptHandle === 'handler-error',
            );
            expect(firstHandlerDelete).toBeGreaterThan(-1);
            expect(send.mock.invocationCallOrder[firstHandlerDelete]).toBeLessThan(
                getByEmail.mock.invocationCallOrder[0],
            );

            messages = [
                { ReceiptHandle: 'delete-fails', Body: 'not-json' },
                { ReceiptHandle: 'left-in-queue', Body: wrap({ ...complaint, mail: {} }) },
            ];
            await expect(readFromQueue('complaint', 'private-queue-url')).rejects.toBe(deleteError);

            send.mockRejectedValueOnce(receiveError);
            await expect(readFromQueue('complaint', 'private-queue-url')).rejects.toBe(
                receiveError,
            );

            messages = [{ ReceiptHandle: 'development-read', Body: 'not-json' }];
            vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, environment: 'development' });
            send.mockClear();
            await expect(readFromQueue('complaint', 'private-queue-url')).resolves.toBe(1);
            expect(send).toHaveBeenCalledTimes(1);
            expect(send).toHaveBeenCalledWith(expect.any(ReceiveMessageCommand));
            expect(report).toHaveBeenCalledTimes(1);

            const metrics = await collect();
            const points = (name: string) => {
                const metric = metrics.find(
                    (metric) =>
                        metric.descriptor.name === `stamhoofd.email.ses.notifications.${name}`,
                );
                return metric?.dataPointType === DataPointType.SUM
                    ? metric.dataPoints.map(({ attributes, value }) => ({ attributes, value }))
                    : undefined;
            };
            expect(points('failed_after_ack')).toEqual([
                { attributes: { queue: 'complaint', step: 'parse' }, value: 3 },
                { attributes: { queue: 'complaint', step: 'handle' }, value: 2 },
            ]);
            expect(points('processed')).toEqual([
                { attributes: { type: 'bounce' }, value: 1 },
                { attributes: { type: 'complaint' }, value: 1 },
            ]);
        });
    } finally {
        vi.unstubAllGlobals();
        setExceptionReporter(undefined);
        getByEmail.mockRestore();
        send.mockRestore();
    }
});
