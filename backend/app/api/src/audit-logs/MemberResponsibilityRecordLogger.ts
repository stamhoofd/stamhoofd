import { logs, SeverityNumber } from '@opentelemetry/api';
import {
    Group,
    Member,
    MemberResponsibilityRecord,
    Organization,
    Platform,
} from '@stamhoofd/models';
import { AuditLogReplacement, AuditLogReplacementType, AuditLogType } from '@stamhoofd/structures';
import { getDefaultGenerator, ModelLogger } from './ModelLogger.js';

const logger = logs.getLogger('@stamhoofd/backend');

const defaultGenerator = getDefaultGenerator({
    created: AuditLogType.MemberResponsibilityRecordAdded,
    updated: AuditLogType.MemberResponsibilityRecordEdited,
    deleted: AuditLogType.MemberResponsibilityRecordDeleted,
});

export const MemberResponsibilityRecordLogger = new ModelLogger(MemberResponsibilityRecord, {
    skipKeys: ['balanceItemId'],
    async optionsGenerator(event) {
        const result = await defaultGenerator(event);

        if (!result) {
            return;
        }

        const member = await Member.getByID(event.model.memberId);
        const group = event.model.groupId ? await Group.getByID(event.model.groupId) : null;

        if (!member) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'No member found for MemberResponsibilityRecord',
            });
            return;
        }

        if (
            event.type === 'updated' &&
            event.changedFields.endDate &&
            event.originalFields.endDate === null
        ) {
            result.type = AuditLogType.MemberResponsibilityRecordDeleted;
            result.generatePatchList = false;
        }

        const platform = await Platform.getSharedStruct();
        let responsibility = platform.config.responsibilities.find(
            (r) => r.id === event.model.responsibilityId,
        );
        if (!responsibility && event.model.organizationId) {
            // Created by the organization itself
            const organization = await Organization.getByID(event.model.organizationId);
            responsibility = organization?.privateMeta.responsibilities.find(
                (r) => r.id === event.model.responsibilityId,
            );
        }

        return {
            ...result,
            data: {
                member,
                group,
                responsibility,
            },
            objectId: event.model.memberId,
        };
    },

    createReplacements(model, options) {
        const map = new Map([
            [
                'r',
                AuditLogReplacement.create({
                    id: model.responsibilityId,
                    value: options.data.responsibility?.name,
                    type: AuditLogReplacementType.MemberResponsibility,
                }),
            ],
            [
                'm',
                AuditLogReplacement.create({
                    id: options.data.member.id,
                    value: options.data.member.details.name,
                    type: AuditLogReplacementType.Member,
                }),
            ],
        ]);

        if (options.data.group) {
            map.set(
                'g',
                AuditLogReplacement.create({
                    id: options.data.group.id,
                    value: options.data.group.settings.name.toString(),
                    type: AuditLogReplacementType.Group,
                }),
            );
        }

        return map;
    },
});
