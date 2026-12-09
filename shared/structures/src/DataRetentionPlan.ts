import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

import { DataRetentionMemberField } from './DataRetention.js';

/**
 * The kind of object a planned item is about. Later phases add orders, emails, documents...
 */
export enum DataRetentionObjectType {
    Member = 'Member',
    /**
     * Answers to record categories of a group, which are stored on the registration.
     */
    Registration = 'Registration',
}

export enum DataRetentionAction {
    Anonymize = 'Anonymize',
    /**
     * Deletes an anonymized member completely, when the term of memberDeletion passed.
     */
    Delete = 'Delete',
    /**
     * Deletes a member that never had a registration. There is no setting for this term.
     */
    DeleteUnregistered = 'DeleteUnregistered',
    /**
     * Erases one built-in field or the answers to a record category sooner than the rest.
     */
    EraseData = 'EraseData',
}

/**
 * Why a planned item will not be executed anymore. Once set, it stays: when the item becomes due again, it is in a later plan.
 */
export enum DataRetentionCancelReason {
    TermExtended = 'TermExtended',
    /**
     * The term starts later, e.g. after a more recent registration.
     */
    LaterStart = 'LaterStart',
    /**
     * Something keeps the object for now, e.g. an open balance.
     */
    Held = 'Held',
    /**
     * The object or the data is gone, e.g. deleted by an administrator.
     */
    Deleted = 'Deleted',
}

/**
 * What keeps a member from being anonymized or deleted, while its term passed.
 */
export enum DataRetentionHoldReason {
    ActiveResponsibility = 'ActiveResponsibility',
    ActiveMembership = 'ActiveMembership',
    AdminAccount = 'AdminAccount',
    OpenBalance = 'OpenBalance',
    /**
     * Only for deleting: the platform still has to charge this membership to the organization.
     */
    UnchargedMembership = 'UnchargedMembership',
}

/**
 * Which data a planned EraseData item erases.
 */
export class DataRetentionPlannedFields extends AutoEncoder {
    @field({ decoder: new EnumDecoder(DataRetentionMemberField), nullable: true })
    field: DataRetentionMemberField | null = null;

    @field({ decoder: new ArrayDecoder(StringDecoder) })
    recordIds: string[] = [];
}

/**
 * One row of the plan: how many objects get this action, for this key.
 */
export class DataRetentionPlanCount extends AutoEncoder {
    @field({ decoder: new EnumDecoder(DataRetentionObjectType) })
    objectType: DataRetentionObjectType;

    @field({ decoder: new EnumDecoder(DataRetentionAction) })
    action: DataRetentionAction;

    @field({ decoder: StringDecoder, nullable: true })
    key: string | null = null;

    @field({ decoder: IntegerDecoder })
    count = 0;
}

export class DataRetentionPlanCancelledCount extends AutoEncoder {
    @field({ decoder: new EnumDecoder(DataRetentionObjectType) })
    objectType: DataRetentionObjectType;

    @field({ decoder: new EnumDecoder(DataRetentionCancelReason) })
    reason: DataRetentionCancelReason;

    @field({ decoder: IntegerDecoder })
    count = 0;
}

export class DataRetentionPlanHeldCount extends AutoEncoder {
    @field({ decoder: new EnumDecoder(DataRetentionHoldReason) })
    reason: DataRetentionHoldReason;

    @field({ decoder: IntegerDecoder })
    count = 0;
}

/**
 * The current plan of a platform or an organization, without names: the screens show the objects with the existing tables.
 */
export class DataRetentionPlanSummary extends AutoEncoder {
    /**
     * Null when nothing is planned for this level.
     */
    @field({ decoder: StringDecoder, nullable: true })
    id: string | null = null;

    /**
     * When the plan runs. Without a plan, when the next plan would run.
     */
    @field({ decoder: DateDecoder })
    executeAt: Date;

    @field({ decoder: DateDecoder, nullable: true })
    recordedAt: Date | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    recalculatedAt: Date | null = null;

    @field({ decoder: new ArrayDecoder(DataRetentionPlanCount) })
    planned: DataRetentionPlanCount[] = [];

    @field({ decoder: new ArrayDecoder(DataRetentionPlanCancelledCount) })
    cancelled: DataRetentionPlanCancelledCount[] = [];

    @field({ decoder: new ArrayDecoder(DataRetentionPlanHeldCount) })
    held: DataRetentionPlanHeldCount[] = [];

    /**
     * Names of the keys in the plan (record categories can belong to groups the screen does not know).
     */
    @field({ decoder: new MapDecoder(StringDecoder, StringDecoder) })
    termNames: Map<string, string> = new Map();

    get plannedCount() {
        return this.planned.reduce((sum, row) => sum + row.count, 0);
    }
}

/**
 * termName is the name of the key of the row (getDataRetentionTermName), only used for EraseData.
 */
export function getDataRetentionPlanCountName(
    row: Pick<DataRetentionPlanCount, 'objectType' | 'action'>,
    termName: string,
): string {
    switch (row.action) {
        case DataRetentionAction.Anonymize:
            return $t('Leden anonimiseren');
        case DataRetentionAction.Delete:
            return $t('Leden volledig verwijderen');
        case DataRetentionAction.DeleteUnregistered:
            return $t('Leden zonder inschrijving verwijderen');
        case DataRetentionAction.EraseData:
            if (row.objectType === DataRetentionObjectType.Registration) {
                return $t('{name} wissen bij inschrijvingen', { name: termName });
            }
            return $t('{name} wissen', { name: termName });
    }
}

export function getDataRetentionCancelReasonName(reason: DataRetentionCancelReason): string {
    switch (reason) {
        case DataRetentionCancelReason.TermExtended:
            return $t('Termijn verlengd');
        case DataRetentionCancelReason.LaterStart:
            return $t('Recentere inschrijving of bestelling');
        case DataRetentionCancelReason.Held:
            return $t('Intussen een reden om te bewaren');
        case DataRetentionCancelReason.Deleted:
            return $t('Intussen manueel verwijderd');
    }
}

export function getDataRetentionHoldReasonName(reason: DataRetentionHoldReason): string {
    switch (reason) {
        case DataRetentionHoldReason.ActiveResponsibility:
            return $t('Leden met een actieve functie');
        case DataRetentionHoldReason.ActiveMembership:
            return $t('Leden met een huidige aansluiting');
        case DataRetentionHoldReason.AdminAccount:
            return $t('Leden met een account met beheerdersrechten');
        case DataRetentionHoldReason.OpenBalance:
            return $t('Leden met een openstaand bedrag');
        case DataRetentionHoldReason.UnchargedMembership:
            return $t('Leden met een aansluiting die nog aangerekend moet worden');
    }
}
