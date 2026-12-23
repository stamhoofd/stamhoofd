import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import type { ModelEvent } from '@stamhoofd/node-database';
import { Database, DatabaseInstance, Model } from '@stamhoofd/node-database';
import { AuditLog } from '@stamhoofd/models';
import { ObjectDiffer } from '@stamhoofd/object-differ';
import type { AuditLogType } from '@stamhoofd/structures';
import {
    AuditLogPatchItem,
    AuditLogPatchItemType,
    AuditLogReplacement,
    AuditLogSource,
} from '@stamhoofd/structures';
import { ContextInstance } from '../helpers/Context.js';
import { AuditLogService } from '../services/AuditLogService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export type ModelEventLogOptions<D> = {
    type: AuditLogType;
    generatePatchList?: boolean;
    data: D;
    mergeInto?: AuditLog;
    objectId?: string;
};

type DefaultLogOptionsType = {
    created?: AuditLogType;
    updated?: AuditLogType;
    deleted?: AuditLogType;
};

type EventOptionsGenerator<M extends Model, D> = (
    event: ModelEvent<M>,
) => ModelEventLogOptions<D> | Promise<ModelEventLogOptions<D> | undefined> | undefined;

export type ModelLoggerOptions<M extends Model, D = undefined> = {
    optionsGenerator: EventOptionsGenerator<M, D>;
    skipKeys?: string[];
    /**
     * Changes of these keys are logged without their values. A key is a field, or the path of a value
     * inside a field (details.securityCode). Unlike skipKeys, which also matches everything that starts
     * with the key, a path has to match exactly.
     */
    sensitiveKeys?: string[];
    /** Model field names mapped to audit-log keys; unmapped fields keep their original name. */
    renamedKeys?: Map<string, string>;
    generateDescription?(
        event: ModelEvent<M>,
        options: ModelEventLogOptions<D>,
    ): string | null | undefined;
    createReplacements?(
        model: M,
        options: ModelEventLogOptions<D>,
    ): Map<string, AuditLogReplacement>;
    postProcess?(
        event: ModelEvent<M>,
        options: ModelEventLogOptions<D>,
        log: AuditLog,
    ): Promise<void> | void;
};

const ModelEventsMap = new WeakMap<Model, { events: AuditLog[] }>();

export function getDefaultGenerator<M extends Model = Model>(
    types: DefaultLogOptionsType,
): EventOptionsGenerator<M, { model: M }> {
    return (event: ModelEvent<M>) => {
        if (event.type === 'created') {
            if (types.created) {
                return { type: types.created, data: { model: event.model } };
            }
            return;
        }

        let mergeInto: AuditLog | undefined = undefined;

        if (event.type === 'updated') {
            // Generate changes list
            if ('deletedAt' in event.changedFields && (event.model as any).deletedAt) {
                if (!('deletedAt' in event.originalFields) || !event.originalFields.deletedAt) {
                    event = {
                        ...event,
                        type: 'deleted',
                    };

                    if (types.deleted) {
                        return { type: types.deleted, data: { model: event.model } };
                    }
                }
            }

            if (types.updated) {
                if (
                    'createdAt' in event.model &&
                    event.model.createdAt instanceof Date &&
                    event.model.createdAt.getTime() >= Date.now() - 1000
                ) {
                    // Ignore quick model changes after insertion: these are often side effects of code that should not be logged
                    // (the created event normally doesn't contain what has been added - so no need to log what has been changed since creation)
                    if (types.created && types.created !== types.updated) {
                        // Merge into create event
                        const events = ModelEventsMap.get(event.model)?.events;
                        if (events && events.length > 0) {
                            mergeInto = events.find((e) => e.type === types.created);
                        }
                    }
                }

                return {
                    type: types.updated,
                    generatePatchList: true,
                    data: { model: event.model },
                    mergeInto,
                };
            }
            return;
        }

        if (event.type === 'deleted') {
            if (types.deleted) {
                return { type: types.deleted, data: { model: event.model } };
            }
            return;
        }
    };
}

export class ModelLogger<ModelType extends typeof Model, M extends InstanceType<ModelType>, D> {
    model: ModelType;
    optionsGenerator: EventOptionsGenerator<M, D>;
    skipKeys: string[] = [];
    sensitiveKeys: string[] = [];
    renamedKeys: Map<string, string> = new Map();
    generateDescription?: (
        event: ModelEvent<M>,
        options: ModelEventLogOptions<D>,
    ) => string | null | undefined;
    createReplacements?: (
        model: M,
        options: ModelEventLogOptions<D>,
    ) => Map<string, AuditLogReplacement>;
    postProcess?: (
        event: ModelEvent<M>,
        options: ModelEventLogOptions<D>,
        log: AuditLog,
    ) => Promise<void> | void;
    static sharedSkipKeys = ['id', 'createdAt', 'updatedAt', 'deletedAt'];
    static sharedSensitiveKeys = ['password'];

    constructor(model: ModelType, options: ModelLoggerOptions<M, D>) {
        this.model = model;
        this.optionsGenerator = options.optionsGenerator;
        this.skipKeys = options.skipKeys ?? [];
        this.generateDescription = options.generateDescription;
        this.createReplacements = options.createReplacements;
        this.postProcess = options.postProcess;
        this.sensitiveKeys = options.sensitiveKeys ?? [];
        this.renamedKeys = options.renamedKeys ?? new Map();
    }

    async logEvent(event: ModelEvent<M>) {
        const log = new AuditLog();
        try {
            const context = ContextInstance.optional;
            let settings = AuditLogService.getContext();

            // While impersonating, a change is made by the administrator behind the
            // session, never by the account they are looking through.
            const actor = context?.impersonatedUser ? context.user : context?.optionalAuth?.user;
            let userId =
                settings?.userId !== undefined
                    ? settings?.userId
                    : (actor?.id ?? settings?.fallbackUserId ?? null);

            if (userId === '1') {
                // System user
                userId = null;

                if (!settings?.source) {
                    if (settings) {
                        settings.source = AuditLogSource.System;
                    } else {
                        settings = { source: AuditLogSource.System };
                    }
                }
            }

            const options = await this.optionsGenerator(event);

            if (!options) {
                return false;
            }
            log.userId = userId;

            log.organizationId =
                context?.organization?.id ?? settings?.fallbackOrganizationId ?? null;

            if (
                'organizationId' in event.model &&
                typeof event.model['organizationId'] === 'string'
            ) {
                // Always override
                log.organizationId = event.model.organizationId;
            }

            if (settings?.source) {
                log.source = settings.source;
            } else if (context) {
                log.source = userId ? AuditLogSource.User : AuditLogSource.Anonymous;
            } else {
                log.source = AuditLogSource.System;
            }

            log.type = options.type;
            log.objectId = options.objectId ?? event.model.getPrimaryKey()?.toString() ?? null;
            log.replacements = this.createReplacements
                ? this.createReplacements(event.model as M, options)
                : new Map();
            log.description =
                (this.generateDescription ? this.generateDescription(event, options) : '') ?? '';

            if (options.generatePatchList && event.type === 'updated') {
                const oldModel = event.getOldModel();

                // Generate changes list
                const changedProperties = Object.keys(event.changedFields).filter(
                    (k) => !this.skipKeys?.includes(k) && !ModelLogger.sharedSkipKeys.includes(k),
                );

                if (changedProperties.length > 0) {
                    for (const key of changedProperties) {
                        if (changedProperties[key] instanceof Model) {
                            // Ignore relations
                            continue;
                        }
                        const renamedKey = this.renamedKeys.get(key) ?? key;
                        if (
                            ModelLogger.sharedSensitiveKeys.includes(key) ||
                            this.sensitiveKeys.includes(key)
                        ) {
                            log.patchList.push(
                                AuditLogPatchItem.create({
                                    key: AuditLogReplacement.key(renamedKey),
                                    type: AuditLogPatchItemType.Changed,
                                }),
                            );
                        } else {
                            const column = event.model.static.columns?.get(key);
                            log.patchList.push(
                                ...ObjectDiffer.diff(
                                    key in oldModel ? oldModel[key] : undefined,
                                    key in event.model ? event.model[key] : undefined,
                                    AuditLogReplacement.key(renamedKey),
                                    column?.decoder,
                                ),
                            );
                        }
                    }

                    // Remove skipped keys
                    if (this.skipKeys) {
                        log.patchList = log.patchList.filter((p) => {
                            for (const s of this.skipKeys) {
                                if (p.key.toKey().startsWith(s)) {
                                    return false;
                                }
                            }
                            return true;
                        });
                    }

                    // Never store the values of sensitive keys inside a changed field. The type stays, so the log
                    // still tells whether the value was added, changed or removed
                    for (const item of log.patchList) {
                        if (this.sensitiveKeys.includes(item.key.toKey())) {
                            item.oldValue = undefined;
                            item.value = undefined;
                        }
                    }

                    if (log.patchList.length === 0 && !log.description) {
                        // No changes or all skipped
                        return false;
                    }
                } else {
                    return false;
                }
            }

            if (this.postProcess) {
                await this.postProcess(event, options, log);
            }

            if (options.mergeInto) {
                // Merge into
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Merging new audit log into existing log',
                });

                if (!options.mergeInto.description) {
                    options.mergeInto.description = log.description;
                }

                if (log.replacements.size) {
                    options.mergeInto.replacements = log.replacements;
                }

                if (!options.mergeInto.patchList.length) {
                    options.mergeInto.patchList = log.patchList;
                }

                if (options.mergeInto.userId === null) {
                    options.mergeInto.userId = log.userId;
                }

                if (options.mergeInto.organizationId === null) {
                    options.mergeInto.organizationId = log.organizationId;
                }

                return await options.mergeInto.save();
            }

            try {
                log.validate();
            } catch (e) {
                void reportException({
                    error: e,
                    boundary: 'backend.audit_log.validate',
                    logger,
                    body: 'AuditLog dit not pass validation',
                });
            }

            const saved = await log.save();

            // Assign to map
            const d = [...(ModelEventsMap.get(event.model)?.events ?? []), log];

            ModelEventsMap.set(event.model, {
                // Limit length of d to 1 - we only use the first event
                events: d.slice(0, 1),
            });
            return saved;
        } catch (e) {
            // MySQL rolled back the whole transaction the change is part of: without the error, the
            // rest of it would run without a transaction, and its writes would be saved one by one
            if (Database.instance.isInTransaction() && DatabaseInstance.isDeadlockError(e)) {
                throw e;
            }
            void reportException({
                error: e,
                boundary: 'backend.audit_log.save',
                logger,
                body: 'Failed to save log',
            });
        }
        return false;
    }
}
