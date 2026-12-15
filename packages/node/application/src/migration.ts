import { logs, SeverityNumber, SpanStatusCode, trace } from '@opentelemetry/api';
import { errorDiagnostics, reportException, shouldReportError } from '@stamhoofd/common-errors';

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
        try {
            await run();
            logger.emit({
                eventName: 'migration.run.completed',
                severityNumber: SeverityNumber.INFO,
                attributes: { ...attributes, elapsedMs: performance.now() - start },
            });
        } catch (error) {
            span.setStatus({ code: SpanStatusCode.ERROR });
            const failure = {
                eventName: 'migration.run.failed',
                // oxlint-disable-next-line stamhoofd/no-direct-error-severity -- Share the report severity with the fallback log for non-Error throws.
                severityNumber: kind === 'migration' ? SeverityNumber.FATAL : SeverityNumber.ERROR,
                attributes: {
                    ...attributes,
                    elapsedMs: performance.now() - start,
                    errorType: errorDiagnostics(error).errorType,
                },
            } as const;
            if (shouldReportError(error)) {
                await reportException({
                    error,
                    boundary: kind === 'seed' ? 'backend.seed' : 'backend.migration',
                    logger,
                    ...failure,
                });
            } else {
                logger.emit(failure);
            }
            throw error;
        } finally {
            span.end();
        }
    });
}
