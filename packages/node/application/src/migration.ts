import { logs, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';

const logger = logs.getLogger('@stamhoofd/node-application');
const tracer = trace.getTracer('@stamhoofd/node-application');

/**
 * Correlate a complete migration or seed run with its logs and exception report.
 * The run span stays active during reporting so Better Stack can link the error to the trace.
 *
 * @param kind - Selects the `migration.kind` attribute and `backend.migration` or `backend.seed` boundary.
 * @param run - All work for this run. Use `throwOnError: true` with `Migration.runAll`
 * so a failed file rejects with the original exception.
 * @throws The original failure after reporting it. Callers handle cleanup and exit status.
 */
export function traceMigrationRun(
    kind: 'migration' | 'seed',
    run: () => Promise<void>,
): Promise<void> {
    const attributes = { 'migration.kind': kind };
    return tracer.startActiveSpan('migration.run', { attributes }, async (span) => {
        const start = performance.now();
        logger.emit({
            eventName: 'migration.run.started',
            severityNumber: SeverityNumber.INFO,
            attributes,
        });
        let errorType: string | undefined;
        try {
            await run();
        } catch (error) {
            span.setStatus({ code: SpanStatusCode.ERROR });
            errorType = errorDiagnostics(error).errorType;
            await reportException(kind === 'seed' ? 'backend.seed' : 'backend.migration', error);
            throw error;
        } finally {
            logger.emit({
                eventName: errorType ? 'migration.run.failed' : 'migration.run.completed',
                severityNumber: errorType ? SeverityNumber.ERROR : SeverityNumber.INFO,
                attributes: { ...attributes, elapsedMs: performance.now() - start, errorType },
            });
            span.end();
        }
    });
}
