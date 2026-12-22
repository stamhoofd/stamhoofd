import { SeverityNumber } from '@opentelemetry/api';
import type { LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { formatApplicationLog } from '@stamhoofd/node-opentelemetry-terminal/application-logs';
import { setImmediate } from 'node:timers/promises';

async function writeBatch(text: string) {
    const stream = process.stdout;
    if (stream.destroyed) return;
    await new Promise<void>((resolve) => {
        // Node calls the write callback before emitting an error for a broken pipe.
        const onError = () => resolve();
        stream.once('error', onError);
        stream.write(text, 'utf8', (error) => {
            if (!error) stream.off('error', onError);
            resolve();
        });
    });
}

/** Keep at most one pending stdout write. A blocked PM2 pipe must not hold up callers. */
export function localLogs(commandWritesFatalDiagnostics = false): LogRecordProcessor {
    const pending: string[] = [];
    let skipped = 0;
    let draining: Promise<void> | undefined;

    async function drain() {
        try {
            while (pending.length) {
                await setImmediate();
                const lines = pending.splice(0, 64);
                if (skipped) {
                    lines.push(`WARN Skipped ${skipped} local log records while output was busy\n`);
                    skipped = 0;
                }
                await writeBatch(lines.join(''));
            }
        } finally {
            draining = undefined;
        }
    }

    const flush = () => draining ?? Promise.resolve();
    return {
        onEmit(record) {
            if (
                commandWritesFatalDiagnostics &&
                record.instrumentationScope.name === '@stamhoofd/node-application' &&
                (record.eventName === 'application.unhandled' ||
                    record.eventName === 'application.startup.failed')
            )
                return;
            if (
                (record.severityNumber ?? SeverityNumber.INFO) < SeverityNumber.INFO &&
                record.eventName !== 'http.request.failed' &&
                record.eventName !== 'process.cpu.sample' &&
                record.eventName !== 'process.memory.sample'
            )
                return;
            if (pending.length >= 512) {
                skipped++;
                return;
            }
            // Later processors change the record for export, so format it right away.
            pending.push(formatApplicationLog(record));
            draining ??= drain().catch(() => {});
        },
        forceFlush: flush,
        shutdown: flush,
    };
}
