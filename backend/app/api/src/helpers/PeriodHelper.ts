import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import type { RegistrationPeriod } from '@stamhoofd/models';
import {
    Group,
    Member,
    MemberResponsibilityRecord,
    Organization,
    OrganizationRegistrationPeriod,
    Platform,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { AuditLogSource, Group as GroupStruct } from '@stamhoofd/structures';
import { PatchOrganizationRegistrationPeriodsEndpoint } from '../endpoints/organization/dashboard/registration-periods/PatchOrganizationRegistrationPeriodsEndpoint.js';
import { AuditLogService } from '../services/AuditLogService.js';
import { AuthenticatedStructures } from './AuthenticatedStructures.js';
import { MemberUserSyncer } from './MemberUserSyncer.js';
import { SetupStepUpdater } from './SetupStepUpdater.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class PeriodHelper {
    static async moveOrganizationToPeriod(organization: Organization, period: RegistrationPeriod) {
        await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
            logger.emit({
                body: 'Moving organization to registration period',
                severityNumber: SeverityNumber.INFO,
            });
            await this.createOrganizationPeriodForPeriod(organization, period);
            organization.periodId = period.id;
            await organization.save();
        });
    }

    static async stopAllResponsibilities() {
        logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Stopping all responsibilities' });
        const platform = await Platform.getSharedPrivateStruct();
        const keepPlatformResponsibilityIds = platform.config.responsibilities
            .filter((r) => !r.organizationBased)
            .map((r) => r.id);
        const keepResponsibilityIds = platform.config.responsibilities
            .filter((r) => !r.organizationBased || r.permissions?.level === PermissionLevel.Full)
            .map((r) => r.id);
        const batchSize = 100;

        let lastId = '';
        let c = 0;

        while (true) {
            const records = await MemberResponsibilityRecord.where(
                {
                    id: { sign: '>', value: lastId },
                    endDate: null,
                },
                {
                    limit: batchSize,
                    sort: ['id'],
                },
            );

            for (const record of records) {
                lastId = record.id;

                const invalid =
                    keepPlatformResponsibilityIds.includes(record.responsibilityId) &&
                    record.organizationId;

                if (!keepResponsibilityIds.includes(record.responsibilityId) || invalid) {
                    record.endDate = new Date();
                    await record.save();
                    c++;
                }
            }

            if (records.length < batchSize) {
                break;
            }
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Done: stopped all responsibilities',
        });
    }

    static async createOrganizationPeriodForPeriod(
        organization: Organization,
        period: RegistrationPeriod,
    ) {
        const oPeriods = await OrganizationRegistrationPeriod.where(
            { periodId: period.id, organizationId: organization.id },
            { limit: 1 },
        );

        if (oPeriods.length) {
            // Already created
            return oPeriods[0];
        }

        const currentPeriod = await organization.getPeriod();
        if (currentPeriod.periodId === period.id) {
            return currentPeriod;
        }

        const struct = await AuthenticatedStructures.organizationRegistrationPeriod(currentPeriod);

        const duplicate = struct.duplicate(period.getStructure());
        return await PatchOrganizationRegistrationPeriodsEndpoint.createOrganizationPeriod(
            organization,
            duplicate,
        );
    }

    static async moveAllOrganizationsToPeriod(period: RegistrationPeriod) {
        const queue = { queue: 'moveAllOrganizationsToPeriod' } as const;
        if (QueueHandler.isRunning(queue)) {
            throw new SimpleError({
                code: 'move_period_pending',
                message: $t('%1cP'),
            });
        }

        await QueueHandler.schedule({
            ...queue,
            handler: async () => {
                for await (const organization of Organization.select().all()) {
                    try {
                        await this.moveOrganizationToPeriod(organization, period);
                    } catch (error) {
                        void reportException(
                            'backend.registration_period.move_organization',
                            error,
                        );
                        logger.emit({
                            severityNumber: SeverityNumber.ERROR,
                            body: 'Error moving organization to period',
                        });
                    }
                }
            },
        });

        // When done: update setup steps
        await SetupStepUpdater.updateSetupStepsForAllOrganizationsInCurrentPeriod();
    }

    static async updateGroupsInPeriod(period: RegistrationPeriod) {
        const queue = { queue: 'updateGroupsInPeriod', id: period.id } as const;

        if (QueueHandler.isRunning(queue)) {
            return;
        }

        logger.emit({
            body: 'Updating groups in registration period',
            severityNumber: SeverityNumber.INFO,
        });

        await QueueHandler.schedule({
            ...queue,
            handler: async () => {
                await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
                    for await (const group of Group.select().where('periodId', period.id).all()) {
                        await PatchOrganizationRegistrationPeriodsEndpoint.patchGroup(
                            GroupStruct.patch({ id: group.id, periodId: period.id }),
                            period,
                        );
                    }
                });
            },
        });
    }
}
