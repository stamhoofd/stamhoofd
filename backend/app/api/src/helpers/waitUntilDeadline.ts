import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics, reportException } from '@stamhoofd/common-errors';
import { isAbortedError, isCanceledError } from '@stamhoofd/queues';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Waits for `promise`, but gives up at `deadline`: a shutdown may not hang on work that never
 * checks its abort signal, or that is stuck on a network call. What is left behind runs again after
 * the restart.
 *
 * Unexpected failures in the awaited work are reported without stopping shutdown.
 */
export async function waitUntilDeadline(
    promise: Promise<unknown>,
    { deadline, description }: { deadline: Date; description: string },
): Promise<void> {
    let timer: NodeJS.Timeout | undefined;

    const timedOut = await Promise.race([
        promise
            .then(() => false)
            .catch((error) => {
                if (isAbortedError(error) || isCanceledError(error)) {
                    return false;
                }
                void reportException('backend.shutdown.wait', error);
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: `Failed to wait for ${description}`,
                    attributes: { errorType: errorDiagnostics(error).errorType },
                });

                return false;
            }),
        new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(true), Math.max(deadline.getTime() - Date.now(), 0));
        }),
    ]);

    // Or the timer keeps the process alive until the deadline it no longer needs
    clearTimeout(timer);

    if (timedOut) {
        logger.emit({
            severityNumber: SeverityNumber.WARN,
            body: `Gave up waiting for ${description} to finish`,
        });
    }
}
