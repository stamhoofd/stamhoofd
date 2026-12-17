import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

import {
    DataRetentionKey,
    DataRetentionMemberField,
    DataRetentionOrderField,
} from './DataRetention.js';

/**
 * The kind of object a planned item is about.
 */
export enum DataRetentionObjectType {
    Member = 'Member',
    /**
     * Deleting a registration, or erasing the answers to record categories of its group (stored on the registration).
     */
    Registration = 'Registration',
    RegistrationInvitation = 'RegistrationInvitation',
    Order = 'Order',
    Document = 'Document',
    /**
     * Deleted with its recipients and attachments.
     */
    Email = 'Email',
    /**
     * An account.
     */
    User = 'User',
    /**
     * The audit log lines of one type and one level: there is one planned item per type, not per line.
     * The objectId is the organization (or DATA_RETENTION_PLATFORM_OBJECT_ID), the key the type, and fields.before the date before which the lines are deleted.
     */
    AuditLog = 'AuditLog',
    /**
     * Payments and balance items that are linked to each other, with their invoices: they are deleted together.
     * The objectId is the smallest id of its balance items and payments, and fields holds the ids of every part.
     * objectCount is the number of balance items and payments.
     */
    PaymentGroup = 'PaymentGroup',
}

/**
 * objectId of the planned audit log items of the platform level.
 */
export const DATA_RETENTION_PLATFORM_OBJECT_ID = 'platform';

export enum DataRetentionAction {
    /**
     * Members, registrations (moved to their own anonymized member) and orders.
     */
    Anonymize = 'Anonymize',
    /**
     * Deletes the object. For a registration: only one that was never completed, the others are anonymized.
     */
    Delete = 'Delete',
    /**
     * Deletes a member without registrations (never completed, or deleted by an administrator). There is no setting for
     * this term.
     */
    DeleteUnregistered = 'DeleteUnregistered',
    /**
     * Erases one built-in field or the answers to a record category sooner than the rest.
     */
    EraseData = 'EraseData',
    /**
     * Erases answers to questions that do not exist anywhere anymore. There is no term: they are in the next plan.
     */
    EraseDeletedAnswers = 'EraseDeletedAnswers',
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
    /**
     * The term started when the data was last checked, and the data was checked again since.
     */
    Reviewed = 'Reviewed',
}

/**
 * Which date a planned term started from, when it is not the usual start (e.g. the end of the last registration).
 */
export enum DataRetentionTermStart {
    /**
     * When the data was last checked, for a term after last checked (DataRetentionTerm.reviewedMonths).
     */
    Reviewed = 'Reviewed',
}

/**
 * What keeps a member or an order from being anonymized or deleted, while its term passed.
 */
export enum DataRetentionHoldReason {
    ActiveResponsibility = 'ActiveResponsibility',
    ActiveMembership = 'ActiveMembership',
    AdminAccount = 'AdminAccount',
    OpenBalance = 'OpenBalance',
    /**
     * The platform still has to charge this membership to the organization. Its price depends on the data of the member
     * (financial support), which anonymizing erases.
     */
    UnchargedMembership = 'UnchargedMembership',
    /**
     * userMode platform: a registration in a working year that is not locked yet. The Metabase statistics of a working
     * year only freeze once it is locked, so anonymizing earlier would change them. A member waits for all its working years.
     */
    PeriodNotLocked = 'PeriodNotLocked',
    /**
     * Accounts: deleted only after the member is anonymized or deleted, which unlinks the account.
     */
    LinkedMember = 'LinkedMember',
}

/**
 * Which data a planned EraseData item erases.
 */
export class DataRetentionPlannedFields extends AutoEncoder {
    @field({ decoder: new EnumDecoder(DataRetentionMemberField), nullable: true })
    field: DataRetentionMemberField | null = null;

    @field({ decoder: new EnumDecoder(DataRetentionOrderField), nullable: true, ...NextVersion })
    orderField: DataRetentionOrderField | null = null;

    @field({ decoder: new ArrayDecoder(StringDecoder) })
    recordIds: string[] = [];

    /**
     * Audit logs: the lines created before this date are deleted.
     */
    @field({ decoder: DateDecoder, nullable: true, ...NextVersion })
    before: Date | null = null;

    /**
     * Payment groups: the parts that are deleted together.
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), ...NextVersion })
    balanceItemIds: string[] = [];

    @field({ decoder: new ArrayDecoder(StringDecoder), ...NextVersion })
    paymentIds: string[] = [];

    @field({ decoder: new ArrayDecoder(StringDecoder), ...NextVersion })
    invoiceIds: string[] = [];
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

    /**
     * Audit logs: the lines of this type created before this date are deleted, to show them in the audit log.
     */
    @field({ decoder: DateDecoder, nullable: true, ...NextVersion })
    before: Date | null = null;
}

export enum DataRetentionPlanStatisticMetric {
    /**
     * Counting phase: the objects that would be planned with the feature flag.
     */
    Counted = 'Counted',
    /**
     * Due objects that stay because they are linked to an object that is not due yet.
     */
    KeptChained = 'KeptChained',
    /**
     * Due objects that stay because what they are linked to is larger than what the planner loads.
     */
    KeptTooLarge = 'KeptTooLarge',
}

/**
 * Numbers the developers keep for each plan, to see what the planner skipped. Not shown to administrators.
 */
export class DataRetentionPlanStatistic extends AutoEncoder {
    @field({ decoder: new EnumDecoder(DataRetentionObjectType) })
    objectType: DataRetentionObjectType;

    @field({ decoder: new EnumDecoder(DataRetentionPlanStatisticMetric) })
    metric: DataRetentionPlanStatisticMetric;

    @field({ decoder: IntegerDecoder })
    count = 0;

    /**
     * The number of linked objects of the largest one.
     */
    @field({ decoder: IntegerDecoder })
    maxSize = 0;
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
    @field({ decoder: new EnumDecoder(DataRetentionObjectType), ...NextVersion })
    objectType = DataRetentionObjectType.Member;

    @field({ decoder: new EnumDecoder(DataRetentionHoldReason) })
    reason: DataRetentionHoldReason;

    @field({ decoder: IntegerDecoder })
    count = 0;
}

/**
 * Whether the current plan is being recalculated, without the counts: cheap to poll.
 */
export class DataRetentionPlanStatus extends AutoEncoder {
    @field({ decoder: BooleanDecoder })
    recalculating = false;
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

    /**
     * The plan is being recalculated: the counts change when it is done.
     */
    @field({ decoder: BooleanDecoder })
    recalculating = false;

    /**
     * Without a plan: the plan of this period is still being made, so it is not known yet what is planned.
     */
    @field({ decoder: BooleanDecoder })
    planning = false;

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
 * termName is the name of the key of the row (getDataRetentionTermName), used for EraseData and types of events.
 */
export function getDataRetentionPlanCountName(
    row: Pick<DataRetentionPlanCount, 'objectType' | 'action'> & { key?: string | null },
    termName: string,
): string {
    switch (row.objectType) {
        case DataRetentionObjectType.Member:
            switch (row.action) {
                case DataRetentionAction.Anonymize:
                    return $t('Leden anonimiseren');
                case DataRetentionAction.DeleteUnregistered:
                    return $t('Leden zonder inschrijving verwijderen');
                case DataRetentionAction.EraseDeletedAnswers:
                    return $t('Antwoorden op verwijderde vragen wissen bij leden');
                default:
                    return $t('{name} wissen', { name: termName });
            }
        case DataRetentionObjectType.Registration:
            switch (row.action) {
                case DataRetentionAction.Anonymize:
                    switch (row.key) {
                        case DataRetentionKey.Events:
                            return $t('Inschrijvingen voor activiteiten anonimiseren');
                        case DataRetentionKey.WaitingLists:
                            return $t('Inschrijvingen op wachtlijsten anonimiseren');
                        case DataRetentionKey.Registrations:
                        case null:
                        case undefined:
                            return $t('Inschrijvingen anonimiseren');
                        default:
                            // A type of event
                            return $t('Inschrijvingen voor {name} anonimiseren', {
                                name: termName,
                            });
                    }
                case DataRetentionAction.Delete:
                    return $t('Onvoltooide inschrijvingen verwijderen');
                case DataRetentionAction.EraseDeletedAnswers:
                    return $t('Antwoorden op verwijderde vragen wissen bij inschrijvingen');
                default:
                    return $t('{name} wissen bij inschrijvingen', { name: termName });
            }
        case DataRetentionObjectType.RegistrationInvitation:
            return $t('Uitnodigingen verwijderen');
        case DataRetentionObjectType.Order:
            switch (row.action) {
                case DataRetentionAction.Anonymize:
                    return $t('Bestellingen anonimiseren');
                case DataRetentionAction.EraseDeletedAnswers:
                    return $t('Antwoorden op verwijderde vragen wissen bij bestellingen');
                default:
                    return $t('{name} wissen bij bestellingen', { name: termName });
            }
        case DataRetentionObjectType.Document:
            if (row.key === (DataRetentionKey.FiscalDocuments as string)) {
                return $t('Fiscale attesten verwijderen');
            }
            return $t('Documenten verwijderen');
        case DataRetentionObjectType.Email:
            return $t('E-mails verwijderen');
        case DataRetentionObjectType.User:
            return $t('Accounts verwijderen');
        case DataRetentionObjectType.AuditLog:
            if (row.key === (DataRetentionKey.AuditLogs as string)) {
                return $t('Logregels verwijderen');
            }
            return $t('Logboek: {name}', { name: termName });
        case DataRetentionObjectType.PaymentGroup:
            return $t('Betalingen en aanrekeningen verwijderen');
    }
}

/**
 * Audit logs have one row per type. In an email or a line of the audit log, one row for all types is enough.
 */
export function combineDataRetentionAuditLogCounts(
    counts: DataRetentionPlanCount[],
): DataRetentionPlanCount[] {
    const auditLogs = counts.filter((row) => row.objectType === DataRetentionObjectType.AuditLog);
    if (auditLogs.length === 0) {
        return counts;
    }
    return [
        ...counts.filter((row) => row.objectType !== DataRetentionObjectType.AuditLog),
        DataRetentionPlanCount.create({
            objectType: DataRetentionObjectType.AuditLog,
            action: DataRetentionAction.Delete,
            key: DataRetentionKey.AuditLogs,
            count: auditLogs.reduce((sum, row) => sum + row.count, 0),
        }),
    ];
}

/**
 * Members without registrations, but with a document, are anonymized 6 months after they were created (key null),
 * the others after the term of members. Both are anonymizing members: one row, so nobody misses a part of them.
 */
export function combineDataRetentionMemberAnonymizeCounts(
    counts: DataRetentionPlanCount[],
): DataRetentionPlanCount[] {
    const isMemberAnonymize = (row: DataRetentionPlanCount) =>
        row.objectType === DataRetentionObjectType.Member &&
        row.action === DataRetentionAction.Anonymize;
    const anonymize = counts.filter(isMemberAnonymize);
    if (anonymize.every((row) => row.key === DataRetentionKey.Members)) {
        return counts;
    }
    const combined = DataRetentionPlanCount.create({
        objectType: DataRetentionObjectType.Member,
        action: DataRetentionAction.Anonymize,
        key: DataRetentionKey.Members,
        count: anonymize.reduce((sum, row) => sum + row.count, 0),
    });
    // In the place of the first row, so the order stays
    return counts.flatMap((row) => {
        if (!isMemberAnonymize(row)) {
            return [row];
        }
        return row === anonymize[0] ? [combined] : [];
    });
}

export function getDataRetentionCancelReasonName(
    reason: DataRetentionCancelReason,
    objectType?: DataRetentionObjectType,
): string {
    if (
        reason === DataRetentionCancelReason.LaterStart &&
        objectType === DataRetentionObjectType.User
    ) {
        return $t('Intussen opnieuw aangemeld');
    }
    if (
        reason === DataRetentionCancelReason.LaterStart &&
        objectType === DataRetentionObjectType.PaymentGroup
    ) {
        return $t('Recentere betaling of aanrekening');
    }
    switch (reason) {
        case DataRetentionCancelReason.TermExtended:
            return $t('Termijn verlengd');
        case DataRetentionCancelReason.LaterStart:
            return $t('Recentere inschrijving of bestelling');
        case DataRetentionCancelReason.Held:
            return $t('Intussen een reden om te bewaren');
        case DataRetentionCancelReason.Deleted:
            return $t('Intussen manueel verwijderd');
        case DataRetentionCancelReason.Reviewed:
            return $t('Opnieuw nagekeken');
    }
}

export function getDataRetentionHoldReasonName(
    reason: DataRetentionHoldReason,
    objectType: DataRetentionObjectType = DataRetentionObjectType.Member,
): string {
    if (objectType === DataRetentionObjectType.Order) {
        // Orders are only held by an open balance
        return $t('Bestellingen met een openstaand bedrag');
    }
    if (objectType === DataRetentionObjectType.Registration) {
        // Registrations are only held until their working year is locked
        return $t('Inschrijvingen in een werkjaar dat nog niet afgesloten is');
    }
    if (objectType === DataRetentionObjectType.User) {
        switch (reason) {
            case DataRetentionHoldReason.AdminAccount:
                return $t('Accounts met beheerdersrechten');
            case DataRetentionHoldReason.OpenBalance:
                return $t('Accounts met een openstaand bedrag');
            default:
                return $t('Accounts gekoppeld aan een lid');
        }
    }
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
        case DataRetentionHoldReason.PeriodNotLocked:
            return $t('Leden met een inschrijving in een werkjaar dat nog niet afgesloten is');
        case DataRetentionHoldReason.LinkedMember:
            return $t('Accounts gekoppeld aan een lid');
    }
}
