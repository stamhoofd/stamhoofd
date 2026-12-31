import { Event, Organization } from '@stamhoofd/models';
import { getDefaultGenerator, ModelLogger } from './ModelLogger.js';
import {
    AuditLogPatchItem,
    AuditLogPatchItemType,
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogType,
} from '@stamhoofd/structures';

export const EventLogger = new ModelLogger(Event, {
    // Follows from the name
    skipKeys: ['searchIndex'],
    optionsGenerator: getDefaultGenerator({
        created: AuditLogType.EventAdded,
        updated: AuditLogType.EventEdited,
        deleted: AuditLogType.EventDeleted,
    }),

    createReplacements(model) {
        return new Map([
            [
                'e',
                AuditLogReplacement.create({
                    id: model.id,
                    value: model.name.toString(),
                    type: AuditLogReplacementType.Event,
                }),
            ],
        ]);
    },

    async postProcess(event, options, log) {
        // Replace groupId key by 'registrations'
        for (const item of log.patchList) {
            if (item.key.value === 'groupId') {
                item.key = AuditLogReplacement.key('registrations');
            }
        }

        // The types of an organization are not found by their id. A change between two of those is not even in the list.
        const { typeId, organizationId } = event.model;
        if (event.type === 'updated' && 'typeId' in event.changedFields && organizationId) {
            const types = (await Organization.getByID(organizationId))?.meta.eventTypes ?? [];
            const getReplacement = (id: string) => {
                const replacement = AuditLogReplacement.uuid(id);
                replacement.value ||= types.find((t) => t.id === id)?.name ?? '';
                return replacement;
            };
            log.patchList = log.patchList.filter((item) => item.key.value !== 'typeId');
            log.patchList.push(
                AuditLogPatchItem.create({
                    key: AuditLogReplacement.key('typeId'),
                    oldValue: getReplacement(event.getOldModel().typeId as string),
                    value: getReplacement(typeId),
                    type: AuditLogPatchItemType.Changed,
                }),
            );
        }
    },
});
