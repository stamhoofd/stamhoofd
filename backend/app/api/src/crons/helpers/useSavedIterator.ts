import { logs, SeverityNumber } from '@opentelemetry/api';
import type { SQLResultNamespacedRow } from '@stamhoofd/node-database';
import type { IterableSQLSelect, SQLSelect } from '@stamhoofd/node-sql';

const logger = logs.getLogger('@stamhoofd/backend');

export function useSavedIterator<T extends object = SQLResultNamespacedRow>(
    start: () => SQLSelect<T>,
    options: { limit: number; maxQueries?: number },
) {
    let savedIterator: IterableSQLSelect<T> | null = null;
    let lastFullRun: Date = new Date(0);

    function updateStatus() {
        if (savedIterator && savedIterator.isDone) {
            savedIterator = null;
            lastFullRun = new Date();

            logger.emit({ severityNumber: SeverityNumber.DEBUG, body: 'Done full loop' });
        }
    }

    const iterate = function () {
        if (savedIterator === null) {
            savedIterator = start().limit(options.limit).all({
                nextEachHook: updateStatus,
            });
        }

        return savedIterator.maxQueries(options.maxQueries ?? 1);
    };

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
