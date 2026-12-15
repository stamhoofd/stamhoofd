import { logs, SeverityNumber } from '@opentelemetry/api';
import { errorDiagnostics } from '@stamhoofd/common-errors';
import { Migration } from '@stamhoofd/node-database';
import {
    DocumentTemplate,
    Group,
    RegistrationPeriod,
    V1GroupMigrationData,
} from '@stamhoofd/models';
import { GroupType, NamedObject } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { SeedTools } from '../helpers/SeedTools.js';

const logger = logs.getLogger('@stamhoofd/backend');

export default new Migration(async () => {
    if (STAMHOOFD.environment === 'test') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'skipped in tests' });
        return;
    }

    if (STAMHOOFD.platformName.toLowerCase() !== 'stamhoofd') {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Skipped for this deployment' });
        return;
    }

    let totalGroups = 0;
    let totalNotFound = 0;

    await SeedTools.loop({
        batchSize: 100,
        query: DocumentTemplate.select(),
        useTransactionPerBatch: true,
        action: async (template: DocumentTemplate) => {
            const groups = template.privateSettings.groups;

            for (const group of groups) {
                totalGroups += 1;
                const newGroup = await getNewGroup(group.group.id, group.cycle);

                // it is possible that the group was deleted
                if (newGroup) {
                    const period = await RegistrationPeriod.getByID(newGroup.periodId);

                    group.group = NamedObject.create({
                        id: newGroup.id,
                        name: newGroup.settings.name.toString(),
                        description:
                            newGroup.type === GroupType.Membership && period
                                ? getPeriodName(period)
                                : Formatter.dateRange(
                                      newGroup.settings.startDate,
                                      newGroup.settings.endDate,
                                  ),
                    });

                    await template.save({ forceSave: true });
                } else {
                    totalNotFound += 1;
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Group not found for document template',
                    });
                }
            }
        },
    });

    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Finished updating groups on document templates:',
    });
    // check if reasonable amount of groups had been found
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: `totalGroups: ${totalGroups}, totalNotFound: ${totalNotFound} (${(totalNotFound / totalGroups) * 100}%)`,
    });
});

// see get name on period structure (same logic)
function getPeriodName(period: RegistrationPeriod) {
    if (period.customName) {
        return period.customName;
    }

    if (Formatter.year(period.endDate) === Formatter.year(period.startDate)) {
        return $t('%7Z') + ' ' + Formatter.year(period.startDate);
    }

    return (
        $t('%7Z') + ' ' + Formatter.year(period.startDate) + ' - ' + Formatter.year(period.endDate)
    );
}

async function getNewGroup(oldGroupId: string, cycle: number) {
    try {
        const migrationData = await V1GroupMigrationData.select()
            .where('oldGroupId', oldGroupId)
            .where('oldCycle', cycle)
            // the group could have been deleted
            .first(false);

        if (!migrationData) {
            return null;
        }

        const newGroupId: string = migrationData.newGroupId;

        return await Group.getByID(newGroupId);
    } catch (e) {
        logger.emit({
            severityNumber: SeverityNumber.ERROR,
            body: 'Failed to find the migrated group for a document template',
            attributes: { errorType: errorDiagnostics(e).errorType },
        });
        throw e;
    }
}
