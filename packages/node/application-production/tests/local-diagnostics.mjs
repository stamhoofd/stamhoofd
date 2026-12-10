import { logs, SeverityNumber } from '@opentelemetry/api';

export default {
    name: 'local-diagnostics',
    async start(lifecycle) {
        const cause = new TypeError('private-failure-marker');
        switch (process.argv[3]) {
            case 'non-error':
                void Promise.reject('private-failure-marker');
                return;
            case 'startup':
                throw cause;
            case 'uncaught':
                setImmediate(() => {
                    throw cause;
                });
                return;
            case 'rejection':
                void Promise.reject(cause);
                return;
        }
        await lifecycle.ready();
        const logger = logs.getLogger('fixture');
        logger.emit({ eventName: 'process.memory.sample', severityNumber: SeverityNumber.DEBUG });
        logger.emit({ eventName: 'process.cpu.sample', severityNumber: SeverityNumber.WARN });
        logger.emit({ body: 'Seed migration failed', severityNumber: SeverityNumber.ERROR });
        if (process.argv[3] === 'shutdown') {
            logger.emit({
                eventName: 'application.shutdown.failed',
                severityNumber: SeverityNumber.FATAL,
                attributes: { signal: 'SIGTERM', errorType: 'TypeError' },
            });
            await lifecycle.close().finally(() => process.exit(1));
        }
        await lifecycle.close();
    },
};
