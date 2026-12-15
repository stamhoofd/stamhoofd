import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { DatabaseCollationService } from './DatabaseCollationService.js';
import { StartupHealthService } from './StartupHealthService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class BootChecksService {
    static async checkDatabaseCollation() {
        const collationMismatchError = await DatabaseCollationService.getMismatchError();

        if (!collationMismatchError) {
            return;
        }

        if (STAMHOOFD.environment === 'production') {
            void reportException(
                'backend.startup.database_collation',
                new Error('MySQL collation does not match API requirements'),
            );
            logger.emit({
                body: 'MySQL collation does not match API requirements',
                severityNumber: SeverityNumber.ERROR,
            });
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Health endpoint will keep returning a non-2xx status until the process is restarted with a fixed database collation',
            });
            StartupHealthService.markUnhealthy(collationMismatchError);
            return;
        }

        throw new Error(collationMismatchError);
    }
}
