import { ROOT_CONTEXT, trace } from '@opentelemetry/api';

const tracer = trace.getTracer('fixture');

export default {
    name: 'stats',
    async start(lifecycle) {
        await lifecycle.ready();
        // Match the real cron registration and the worker's nested operation scopes.
        for (const worker of ['otherWorker', 'syncPlatformStatistics']) {
            tracer.startActiveSpan(
                'cron.execute',
                { attributes: { worker } },
                ROOT_CONTEXT,
                (job) => {
                    if (worker === 'syncPlatformStatistics') {
                        tracer.startActiveSpan('statistics.cycle', (cycle) => {
                            for (const stage of ['incremental', 'deletes', 'settle']) {
                                tracer.startSpan(`statistics.${stage}`).end();
                            }
                            cycle.end();
                        });
                    }
                    job.end();
                },
            );
        }
        await lifecycle.close();
    },
};
