import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';

const logger = logs.getLogger('@stamhoofd/excel-writer');
const expectedAbortCodes = new Set([
    'ABORT_ERR',
    'ERR_STREAM_DESTROYED',
    'ERR_STREAM_PREMATURE_CLOSE',
]);

export async function abortExcelWriter(writer: { abort(): Promise<void> }, failureMessage: string) {
    try {
        await writer.abort();
    } catch (error) {
        if (error instanceof Error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (
                error.name === 'AbortError' ||
                expectedAbortCodes.has(code ?? '') ||
                (code === 'ERR_INVALID_STATE' &&
                    (error.message === 'Invalid state: WritableStream is closed' ||
                        error.message === 'Invalid state: WritableStream is locked'))
            ) {
                return;
            }
        }
        reportExcelCleanupFailure('backend.excel.abort', failureMessage);
    }
}

export function reportExcelCleanupFailure(boundary: string, message: string) {
    // Filesystem and stream exceptions can contain temporary paths.
    void reportException({ boundary, error: new Error(message), logger, body: message });
}
