import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { Migration } from '@stamhoofd/node-database';
import { Group, RegistrationPeriod } from '@stamhoofd/models';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Fills the cached period of groups that don't have one yet. The original migration (1752848565) only ran for the Stamhoofd platform.
 */
export async function fillGroupCachedPeriods() {
    const periods = new Map<string, RegistrationPeriod | null>();

    await SeedTools.loop({
        query: Group.select(),
        batchSize: 100,
        action: async (group: Group) => {
            if (group.settings.period) {
                return;
            }

            if (!periods.has(group.periodId)) {
                periods.set(
                    group.periodId,
                    (await RegistrationPeriod.getByID(group.periodId)) ?? null,
                );
            }
            const period = periods.get(group.periodId);
            if (!period) {
                void reportException(
                    'backend.seed.group_missing_period',
                    new Error('Registration period missing for group'),
                );
                logger.emit({
                    severityNumber: SeverityNumber.ERROR,
                    body: 'No registration period found for group',
                });
                return;
            }

            group.settings.period = period.getBaseStructure();
            await group.save();
        },
    });
}

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    await fillGroupCachedPeriods();
});
