import { logs, SeverityNumber } from '@opentelemetry/api';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import type { IterableSQLSelect, SQLSelect } from '@stamhoofd/node-sql';

const logger = logs.getLogger('@stamhoofd/backend');

/** Resume a bounded scan across ticks. Only exhaustion advances `lastFullRun`. */
export function useSavedIterator<T extends object = SQLResultNamespacedRow>(
    start: () => SQLSelect<T>,
    options: { limit: number; maxQueries?: number },
) {
    let savedIterator: IterableSQLSelect<T> | null = null;
    let lastFullRun: Date = new Date(0);

    async function* iterate(): AsyncGenerator<T> {
        savedIterator ??= start().limit(options.limit).all();
        yield* savedIterator.maxQueries(options.maxQueries ?? 1);

        // A full page requires another query, which can be empty and yield no rows.
        if (savedIterator.isDone) {
            savedIterator = null;
            lastFullRun = new Date();

            logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Done full loop' });
        }
    }

    const isHoursAgo = function (hours: number) {
        return lastFullRun.getTime() < new Date().getTime() - 1000 * 60 * 60 * hours;
    };

    return {
        iterate,
        get lastFullRun() {
            return lastFullRun;
        },
        isHoursAgo,
    };
}
