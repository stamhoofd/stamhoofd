import type { MigrationOutput } from '@stamhoofd/node-database';
import { terminalMigrationOutput } from '@stamhoofd/node-database';

/**
 * Forward free-form migration messages to the logger, buffering them in quiet
 * runs until an error occurs. Structured lifecycle events do not pass through this buffer.
 */
export async function withMigrationOutput(
    run: (output: MigrationOutput) => Promise<void>,
    verbose: boolean,
): Promise<void> {
    if (verbose) {
        await run(terminalMigrationOutput);
        return;
    }

    const pending: string[] = [];
    const flush = () => {
        for (const message of pending) {
            terminalMigrationOutput.log(message);
        }
        pending.length = 0;
    };

    try {
        await run({
            log: (message) => {
                pending.push(message);
            },
            error: (message, cause) => {
                flush();
                terminalMigrationOutput.error(message, cause);
            },
        });
    } catch (error) {
        flush();
        throw error;
    }
}
