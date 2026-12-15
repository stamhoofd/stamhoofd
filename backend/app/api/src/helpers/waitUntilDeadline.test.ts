import { logs, SeverityNumber } from '@opentelemetry/api';
import type { LogRecord } from '@opentelemetry/api';
import { sleep } from '@stamhoofd/utility';
import { waitUntilDeadline } from './waitUntilDeadline.js';

describe('Helper.waitUntilDeadline', () => {
    let records: LogRecord[] = [];

    beforeAll(() => {
        logs.setGlobalLoggerProvider({
            getLogger: (scope) => ({
                enabled: () => true,
                emit(record: LogRecord) {
                    if (
                        scope === '@stamhoofd/backend' &&
                        (record.severityNumber ?? 0) >= SeverityNumber.WARN
                    ) {
                        records.push(record);
                    }
                },
            }),
        });
    });

    beforeEach(() => {
        records = [];
    });

    afterAll(() => {
        logs.disable();
    });

    const deadlineIn = (ms: number) => new Date(Date.now() + ms);

    test('returns as soon as the work finishes', async () => {
        const started = Date.now();
        await waitUntilDeadline(sleep(10), { deadline: deadlineIn(60_000), description: 'work' });

        expect(Date.now() - started).toBeLessThan(1000);
        expect(records).toHaveLength(0);
    });

    test('gives up on work that never finishes', async () => {
        await waitUntilDeadline(new Promise(() => {}), {
            deadline: deadlineIn(20),
            description: 'work',
        });

        expect(records).toContainEqual(
            expect.objectContaining({ body: 'Gave up waiting for work to finish' }),
        );
    });

    test('a deadline that already passed does not wait', async () => {
        await waitUntilDeadline(sleep(60_000), {
            deadline: deadlineIn(-1000),
            description: 'work',
        });

        expect(records).toContainEqual(
            expect.objectContaining({ body: 'Gave up waiting for work to finish' }),
        );
    });

    test('a failure in the work is logged instead of thrown', async () => {
        await waitUntilDeadline(Promise.reject(new Error('Broken')), {
            deadline: deadlineIn(60_000),
            description: 'work',
        });

        expect(records).toEqual([
            expect.objectContaining({
                body: 'Failed to wait for work',
                eventName: 'exception.reported',
                severityNumber: SeverityNumber.ERROR,
                attributes: expect.objectContaining({
                    'exception.boundary': 'backend.shutdown.wait',
                }),
            }),
        ]);
    });
});
