import { StripeAccount } from '@stamhoofd/models';
import {
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLogSource,
    AuditLogType,
} from '@stamhoofd/structures';
import { getDefaultGenerator, ModelLogger } from './ModelLogger.js';

const defaultGenerator = getDefaultGenerator({
    created: AuditLogType.StripeAccountAdded,
    updated: AuditLogType.StripeAccountEdited,
    deleted: AuditLogType.StripeAccountDeleted,
});

export const StripeAccountLogger = new ModelLogger(StripeAccount, {
    skipKeys: [
        'refreshedAt',
        'sentToStripeAt',
        // The raw Stripe account with personal data. What we use of it is logged with the other fields.
        'meta.blob',
        // Explanations of a status that is already logged
        'meta.capability_problems',
        'meta.requirements.errors',
        'meta.future_requirements.errors',
    ],

    async optionsGenerator(event) {
        const result = await defaultGenerator(event);

        if (!result) {
            return;
        }

        if (
            event.type === 'updated' &&
            'status' in event.changedFields &&
            event.changedFields.status === 'deleted'
        ) {
            result.type = AuditLogType.StripeAccountDeleted;
            result.generatePatchList = false;
        }

        return result;
    },

    createReplacements(model) {
        return new Map([
            [
                'a',
                AuditLogReplacement.create({
                    id: model.id,
                    value: model.accountId,
                    type: AuditLogReplacementType.StripeAccount,
                }),
            ],
        ]);
    },

    postProcess: (event, _options, log) => {
        if (log.type === AuditLogType.StripeAccountEdited) {
            if (
                event.type === 'updated' &&
                event.getOldModel().getStructure().name !== event.model.getStructure().name
            ) {
                // Can be renamed by a user. A change at Stripe already has no user.
                return;
            }

            // The other changes are never caused by a user
            log.userId = null;

            if (log.source === AuditLogSource.User) {
                log.source = AuditLogSource.System;
            }
        }
    },
});
