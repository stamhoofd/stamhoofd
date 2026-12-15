import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/backend');

const UNIQUE_KEY_NAME = 'email';

/**
 * This service is responsible for creating MySQL unique constraints on boot depending on the environment configuration.
 * If STAMHOOFD.userMode = 'platform' then we'll create a unique constraint on the email column of the user table.
 * If not, we'll delete the constraint if it exists.
 */
export class UniqueUserService {
    static async hasUniqueConstraint() {
        const [results] = await Database.select('SHOW INDEX FROM `users` WHERE Key_name = ?', [
            UNIQUE_KEY_NAME,
        ]);
        return results.length > 0;
    }

    static async check() {
        if (STAMHOOFD.userMode === 'platform') {
            if (!(await this.hasUniqueConstraint())) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Unique constraint is missing. Creating it now',
                });
                await this.createConstraint();
            }
        } else if (await this.hasUniqueConstraint()) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Unique constraint exists but should be removed. Deleting it now',
            });
            await this.dropConstraint();
        }
    }

    static async createConstraint() {
        try {
            await Database.statement(
                'ALTER TABLE `users` ADD UNIQUE INDEX `' +
                    UNIQUE_KEY_NAME +
                    '` (`email`) USING BTREE;',
            );
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Unique constraint created' });
        } catch (e) {
            void reportException('backend.database.create_unique_user_constraint', e);
            logger.emit({
                body: 'Failed to create unique user email constraint',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    static async dropConstraint() {
        try {
            await Database.statement('ALTER TABLE `users` DROP INDEX `' + UNIQUE_KEY_NAME + '`;');
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Unique constraint dropped' });
        } catch (e) {
            void reportException('backend.database.drop_unique_user_constraint', e);
            logger.emit({
                body: 'Failed to drop unique user email constraint',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }
}
