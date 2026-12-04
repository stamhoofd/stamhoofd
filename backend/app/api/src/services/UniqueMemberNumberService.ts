import { Database } from '@stamhoofd/node-database';
import chalk from 'chalk';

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
                console.warn(
                    '[UniqueMemberNumberService] Unique constraint for userMode organization exists but should be removed. Deleting it now...',
                );
                await this.dropConstraint(UNIQUE_KEY_ORGANIZATION);
            }

            if (!(await this.hasUniqueConstraint(UNIQUE_KEY_PLATFORM))) {
                console.warn(
                    '[UniqueMemberNumberService] Unique constraint for userMode platform is missing. Creating it now...',
                );
                await this.createConstraintForPlatform();
            }
        } else {
            if (await this.hasUniqueConstraint(UNIQUE_KEY_PLATFORM)) {
                console.warn(
                    '[UniqueMemberNumberService] Unique constraint for userMode platform exists but should be removed. Deleting it now...',
                );
                await this.dropConstraint(UNIQUE_KEY_PLATFORM);
            }

            if (await this.hasUniqueConstraint(UNIQUE_KEY_ORGANIZATION)) {
                console.warn(
                    '[UniqueMemberNumberService] Unique constraint for userMode organization exists but should be removed. Deleting it now...',
                );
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
            console.log('[UniqueMemberNumberService] Unique constraint dropped.');
        } catch (e) {
            console.error(
                chalk.red(
                    `[UniqueMemberNumberService] Failed to drop unique constraint "${key}" of members table:`,
                ),
                e,
            );
        }
    }

    private static async createConstraintForPlatform() {
        try {
            await Database.statement(
                'ALTER TABLE `members` ADD UNIQUE INDEX `' +
                    UNIQUE_KEY_PLATFORM +
                    '` (`memberNumber`) USING BTREE;',
            );
            console.log('[UniqueMemberNumberService] Unique constraint created.');
        } catch (e) {
            console.error(
                chalk.red(
                    '[UniqueMemberNumberService] Failed to create unique constraint on memberNumber column of members table:',
                ),
                e,
            );
        }
    }
}
