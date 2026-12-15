import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Database } from '@stamhoofd/node-database';

const logger = logs.getLogger('@stamhoofd/backend');

const UNIQUE_KEY_PLATFORM = 'memberNumber';
const UNIQUE_KEY_ORGANIZATION = 'memberNumber_organizationId';

/**
 * This service is responsible for creating MySQL unique constraints on boot depending on the environment configuration.
 * If STAMHOOFD.userMode = 'platform' then we'll create a unique constraint on the memberNumber column of the member table.
 * If 'organization' we will not create a unique constraint on memberNumber and organizationId (we did in the past)
 *  */
export class UniqueMemberNumberService {
    static async check() {
        if (STAMHOOFD.userMode === 'platform') {
            if (await this.hasUniqueConstraint(UNIQUE_KEY_ORGANIZATION)) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Unique constraint for userMode organization exists but should be removed. Deleting it now',
                });
                await this.dropConstraint(UNIQUE_KEY_ORGANIZATION);
            }

            if (!(await this.hasUniqueConstraint(UNIQUE_KEY_PLATFORM))) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Unique constraint for userMode platform is missing. Creating it now',
                });
                await this.createConstraintForPlatform();
            }
        } else {
            if (await this.hasUniqueConstraint(UNIQUE_KEY_PLATFORM)) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Unique constraint for userMode platform exists but should be removed. Deleting it now',
                });
                await this.dropConstraint(UNIQUE_KEY_PLATFORM);
            }

            if (await this.hasUniqueConstraint(UNIQUE_KEY_ORGANIZATION)) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Unique constraint for userMode organization exists but should be removed. Deleting it now',
                });
                await this.dropConstraint(UNIQUE_KEY_ORGANIZATION);
            }
        }
    }

    private static async hasUniqueConstraint(key: string) {
        const [results] = await Database.select('SHOW INDEX FROM `members` WHERE Key_name = ?', [
            key,
        ]);
        return results.length > 0;
    }

    private static async dropConstraint(key: string) {
        try {
            await Database.statement('ALTER TABLE `members` DROP INDEX `' + key + '`;');
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Unique constraint dropped' });
        } catch (e) {
            void reportException('backend.database.drop_unique_member_number_constraint', e);
            logger.emit({
                body: 'Failed to drop unique member number constraint',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }

    private static async createConstraintForPlatform() {
        try {
            await Database.statement(
                'ALTER TABLE `members` ADD UNIQUE INDEX `' +
                    UNIQUE_KEY_PLATFORM +
                    '` (`memberNumber`) USING BTREE;',
            );
            logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Unique constraint created' });
        } catch (e) {
            void reportException('backend.database.create_unique_member_number_constraint', e);
            logger.emit({
                body: 'Failed to create unique member number constraint',
                severityNumber: SeverityNumber.ERROR,
            });
        }
    }
}
