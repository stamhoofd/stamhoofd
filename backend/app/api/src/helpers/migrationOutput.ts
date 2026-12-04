import type { MigrationOutput } from '@stamhoofd/node-database';

export async function withMigrationOutput(
    run: (output: MigrationOutput) => Promise<void>,
    verbose: boolean,
): Promise<void> {
    if (verbose) {
        await run(console);
        return;
    }

    const pending: string[] = [];
    const flush = () => {
        for (const message of pending) {
            console.log(message);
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
                if (cause === undefined) {
                    console.error(message);
                } else {
                    console.error(message, cause);
                }
            },
        });
    } catch (error) {
        flush();
        throw error;
    }
}
