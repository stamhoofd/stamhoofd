import {
    context,
    logs,
    propagation,
    SeverityNumber,
    SpanStatusCode,
    trace,
} from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { registerCron, startCrons, stopCrons } from '@stamhoofd/crons';
import { initializeTelemetry } from '@stamhoofd/node-application';
import { requestAttributes } from '@stamhoofd/node-application/request-attributes';
import { Database } from '@stamhoofd/node-database';
import { expect, it, vi } from 'vitest';

it('runs a scheduled job in an independent trace, names it on its logs and records a bounded failure', async () => {
    let completed: unknown;
    const databaseSpans: { name: string; parentSpanId?: string }[] = [];
    const jobLogs: unknown[] = [];
    const failureLogs: unknown[] = [];
    const telemetry = initializeTelemetry('cron-test', {
        logs: [
            () => ({
                onEmit(record, scope) {
                    if (record.body === 'Logged by the job') jobLogs.push(record.attributes);
                    if (record.attributes['exception.boundary']) {
                        // Exception reports only have the logs of the job inside its scope.
                        const job = requestAttributes(scope);
                        failureLogs.push({ ...record.attributes, job });
                    }
                },
                async forceFlush() {},
                async shutdown() {},
            }),
        ],
        traces: () => ({
            /** Captures completed spans only. */
            onStart() {},
            /** Records the scheduled worker and its database operations for parentage assertions. */
            onEnd(span) {
                if (span.attributes['db.system.name'] === 'mysql') {
                    databaseSpans.push({
                        name: span.name,
                        parentSpanId: span.parentSpanContext?.spanId,
                    });
                }
                if (span.name === 'cron.execute' && span.attributes.worker === 'test_worker') {
                    completed = {
                        spanId: span.spanContext().spanId,
                        parentSpanId: span.parentSpanContext?.spanId,
                        status: span.status,
                        attributes: span.attributes,
                        events: span.events,
                    };
                }
            },
            /** Nothing is buffered: completed spans are recorded synchronously. */
            async forceFlush() {},
            /** The in-memory recorder holds no transport resources. */
            async shutdown() {},
        }),
    });
    vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, environment: 'development', CRONS_DISABLED: false });
    let activeSpanId: string | undefined;
    try {
        registerCron('test_worker', async () => {
            await Database.statement('SELECT 1');
            logs.getLogger('cron-test').emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Logged by the job',
            });
            // An error the job handles itself is named after the job too.
            void reportException({
                error: new Error('handled inside the job'),
                boundary: 'backend.test.handled',
                logger: logs.getLogger('cron-test'),
            });
            activeSpanId = trace.getActiveSpan()?.spanContext().spanId;
            throw new Error('private cron error');
        });
        trace.getTracer('cron-test').startActiveSpan('startup', (startup) => {
            try {
                startCrons({ allowReadOnly: true, allowBeforeSeeds: true });
            } finally {
                startup.end();
            }
        });

        await vi.waitFor(() => {
            expect(activeSpanId).toBeDefined();
            expect(completed).toEqual({
                spanId: activeSpanId,
                parentSpanId: undefined,
                status: { code: SpanStatusCode.ERROR },
                attributes: { worker: 'test_worker', 'error.type': 'execution' },
                events: [],
            });
            expect(jobLogs).toEqual([{ worker: 'test_worker' }]);
            expect(failureLogs).toEqual([
                expect.objectContaining({
                    worker: 'test_worker',
                    'exception.boundary': 'backend.test.handled',
                    job: { worker: 'test_worker' },
                }),
                expect.objectContaining({
                    worker: 'test_worker',
                    'exception.boundary': 'backend.cron.execute',
                    job: { worker: 'test_worker' },
                }),
            ]);
            expect(databaseSpans.filter((span) => span.parentSpanId === activeSpanId)).toEqual([
                { name: 'SELECT', parentSpanId: activeSpanId },
            ]);
        });
    } finally {
        stopCrons();
        vi.unstubAllGlobals();
        await telemetry.shutdown();
        trace.disable();
        logs.disable();
        context.disable();
        propagation.disable();
    }
});
