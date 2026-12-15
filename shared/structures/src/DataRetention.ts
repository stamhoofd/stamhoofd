import {
    AutoEncoder,
    field,
    NumberDecoder,
    StringDecoder,
    ArrayDecoder,
} from '@stamhoofd/common-encoding';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';

import { AuditLogType, FixedRetentionAuditLogTypes, getAuditLogTypeName } from './AuditLog.js';
import type { RecordCategory } from './members/records/RecordCategory.js';

/**
 * Keys without a variable part. Every term has a key, and keys form a tree: see getDataRetentionParentKey.
 */
export enum DataRetentionKey {
    /** When a member is anonymized */
    Members = 'members',
    /** When an anonymized member is deleted completely. Not a child of members: it can only be longer. */
    MemberDeletion = 'memberDeletion',
    Registrations = 'registrations',
    Events = 'registrations.events',
    WaitingLists = 'registrations.waitingLists',
    Invitations = 'registrations.invitations',
    Orders = 'orders',
    Payments = 'payments',
    /** Fiscal documents and other documents are next to each other: the minimum of fiscal documents does not apply to other documents */
    FiscalDocuments = 'documents.fiscal',
    OtherDocuments = 'documents.other',
    Emails = 'emails',
    AuditLogs = 'auditLogs',
    Accounts = 'accounts',
}

/**
 * Built-in data of a member that can be erased sooner than the member itself, in the order of the personal data settings.
 */
export enum DataRetentionMemberField {
    FinancialSupport = 'financialSupport',
    Gender = 'gender',
    BirthDay = 'birthDay',
    NationalRegisterNumber = 'nationalRegisterNumber',
    Parents = 'parents',
    Phone = 'phone',
    EmailAddress = 'emailAddress',
    Address = 'address',
    EmergencyContacts = 'emergencyContacts',
    UitpasNumber = 'uitpasNumber',
}

/**
 * Customer data of an order that can be erased sooner than the order is anonymized.
 * The name has no own term: without the name an order is as good as anonymized.
 */
export enum DataRetentionOrderField {
    EmailAddress = 'emailAddress',
    Phone = 'phone',
    Address = 'address',
    BirthDay = 'birthDay',
    Gender = 'gender',
}

/**
 * Who sets the term of a key. Both: each level sets a term for the data that belongs to it (e.g. emails sent by the platform).
 */
export enum DataRetentionOwner {
    Platform = 'Platform',
    Organization = 'Organization',
    Both = 'Both',
}

const MEMBER_FIELD_PREFIX = 'members.field.';
const RECORD_CATEGORY_PREFIX = 'members.recordCategory.';
const RECORD_PREFIX = 'members.record.';
const AUDIT_LOG_TYPE_PREFIX = 'auditLogs.type.';
const EVENT_TYPE_PREFIX = 'registrations.events.type.';
const ORDER_FIELD_PREFIX = 'orders.field.';
const ORDER_WEBSHOP_PREFIX = 'orders.webshop.';
const ORDER_RECORD_CATEGORY_INFIX = '.recordCategory.';

export const DATA_RETENTION_MAXIMUM_MONTHS = 100 * 12;

/**
 * Audit logs about the retention terms themselves (FixedRetentionAuditLogTypes) are kept this long, whatever the terms of the audit log are.
 */
export const DATA_RETENTION_FIXED_AUDIT_LOG_MONTHS = 5 * 12;

/**
 * Since this date (release v2.138.0), users.lastActiveAt is updated at every sign in and refresh of a session.
 * An account without lastActiveAt was not used since then, so its term starts at this date (or when it was created, if later).
 */
export const DATA_RETENTION_ACCOUNT_ACTIVITY_TRACKED_SINCE = new Date('2026-07-31T00:00:00+02:00');

/**
 * Members that never had a registration are deleted after this many months. There is no setting for this.
 */
export const DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS = 6;

/**
 * How often the plan runs, in months. At the start of each period, the plan of the previous period is executed
 * and a new plan is recorded for everything that is due by the end of the new period.
 * Changing this value (e.g. to 3 for quarters) is all it takes to change the rhythm.
 */
export const DATA_RETENTION_INTERVAL_MONTHS = 1;

/**
 * The period that contains this date, aligned to calendar months in Belgian time: with 3 months
 * January–March, April–June, … The end is the start of the next period, which is when the plan of this period runs.
 */
export function getDataRetentionPeriod(
    date: Date,
    intervalMonths = DATA_RETENTION_INTERVAL_MONTHS,
): { start: Date; end: Date } {
    const local = Formatter.luxon(date);
    const firstMonth = Math.floor((local.month - 1) / intervalMonths) * intervalMonths + 1;
    const start = local.set({ month: firstMonth }).startOf('month');
    return {
        start: start.toJSDate(),
        end: start.plus({ months: intervalMonths }).toJSDate(),
    };
}

/**
 * In Belgian time, so a date at midnight stays on the same day of the month.
 * Clamps to the end of the month: 31 August plus 6 months is 28 February, not 3 March.
 */
export function addDataRetentionMonths(date: Date, months: number): Date {
    return Formatter.luxon(date).plus({ months }).toJSDate();
}

/**
 * A missing row means the default. Children without a default follow their parent.
 */
const DEFAULT_MONTHS: Partial<Record<DataRetentionKey, number | null>> = {
    [DataRetentionKey.Members]: 5 * 12,
    [DataRetentionKey.MemberDeletion]: null,
    [DataRetentionKey.Registrations]: 10 * 12,
    [DataRetentionKey.Events]: 5 * 12,
    [DataRetentionKey.WaitingLists]: 2 * 12,
    [DataRetentionKey.Invitations]: 12,
    [DataRetentionKey.Orders]: 3 * 12,
    [DataRetentionKey.Payments]: 10 * 12,
    [DataRetentionKey.FiscalDocuments]: 10 * 12,
    [DataRetentionKey.OtherDocuments]: 10 * 12,
    [DataRetentionKey.Emails]: 2 * 12,
    [DataRetentionKey.AuditLogs]: 2 * 12,
    [DataRetentionKey.Accounts]: 3 * 12,
};

const MINIMUM_MONTHS: Partial<Record<DataRetentionKey, number>> = {
    [DataRetentionKey.Payments]: 12,
    [DataRetentionKey.FiscalDocuments]: 10 * 12,
};

/**
 * The shortest term the server accepts for a key, or null without a minimum.
 */
export function getDataRetentionMinimumMonths(key: DataRetentionKey): number | null {
    return MINIMUM_MONTHS[key] ?? null;
}

const STATIC_PARENTS: Partial<Record<DataRetentionKey, DataRetentionKey>> = {
    [DataRetentionKey.Events]: DataRetentionKey.Registrations,
    [DataRetentionKey.WaitingLists]: DataRetentionKey.Registrations,
    [DataRetentionKey.Invitations]: DataRetentionKey.Registrations,
};

export function getDataRetentionMemberFieldKey(memberField: DataRetentionMemberField): string {
    return MEMBER_FIELD_PREFIX + memberField;
}

export function getDataRetentionRecordCategoryKey(categoryId: string): string {
    return RECORD_CATEGORY_PREFIX + categoryId;
}

export function getDataRetentionRecordKey(recordId: string): string {
    return RECORD_PREFIX + recordId;
}

/**
 * The audit log lines of one type. Can be longer or shorter than the term of the audit log.
 */
export function getDataRetentionAuditLogTypeKey(type: AuditLogType): string {
    return AUDIT_LOG_TYPE_PREFIX + type;
}

/**
 * The type of audit log lines of the key, also for the fixed types (which have no term that can be set). Null for other keys.
 */
export function parseDataRetentionAuditLogTypeKey(key: string): AuditLogType | null {
    if (!key.startsWith(AUDIT_LOG_TYPE_PREFIX)) {
        return null;
    }
    const type = key.substring(AUDIT_LOG_TYPE_PREFIX.length);
    if (!(Object.values(AuditLogType) as string[]).includes(type)) {
        return null;
    }
    return type as AuditLogType;
}

/**
 * The term of the audit log lines of this type: the fixed term, the own term of the type (also when longer), or else the term of the audit log.
 */
export function getDataRetentionAuditLogTerm(
    type: AuditLogType,
    lookup: DataRetentionTermLookup,
    context: DataRetentionContext,
): number | null {
    if (FixedRetentionAuditLogTypes.includes(type)) {
        return DATA_RETENTION_FIXED_AUDIT_LOG_MONTHS;
    }
    return getDataRetentionTerm(getDataRetentionAuditLogTypeKey(type), lookup, context);
}

export function getDataRetentionEventTypeKey(eventTypeId: string): string {
    return EVENT_TYPE_PREFIX + eventTypeId;
}

export function getDataRetentionOrderFieldKey(orderField: DataRetentionOrderField): string {
    return ORDER_FIELD_PREFIX + orderField;
}

/**
 * The answers to a record category of a webshop, also of the categories of its products.
 * The webshop is part of the key, so the screen can group the categories per webshop.
 */
export function getDataRetentionOrderRecordCategoryKey(webshopId: string, categoryId: string): string {
    return ORDER_WEBSHOP_PREFIX + webshopId + ORDER_RECORD_CATEGORY_INFIX + categoryId;
}

function parseOrderRecordCategoryKey(key: string): { webshopId: string; categoryId: string } | null {
    if (!key.startsWith(ORDER_WEBSHOP_PREFIX)) {
        return null;
    }
    const rest = key.substring(ORDER_WEBSHOP_PREFIX.length);
    const index = rest.indexOf(ORDER_RECORD_CATEGORY_INFIX);
    if (index <= 0) {
        return null;
    }
    const categoryId = rest.substring(index + ORDER_RECORD_CATEGORY_INFIX.length);
    if (!categoryId) {
        return null;
    }
    return { webshopId: rest.substring(0, index), categoryId };
}

/**
 * A record category that can hold answers of members, with the level that sets its term.
 */
export type DataRetentionRecordCategoryEntry = {
    category: RecordCategory;
    owner: DataRetentionOwner.Platform | DataRetentionOwner.Organization;
};

/**
 * What the key tree needs to know besides the keys: where record categories are and who manages them.
 * Build it with buildDataRetentionContext.
 */
export type DataRetentionContext = {
    recordCategories: DataRetentionRecordCategoryEntry[];
    /**
     * Types of events of the platform (PlatformEventType).
     */
    eventTypes: { id: string; name: string }[];
    /**
     * Webshops of the organization, with the record categories of the webshop and its products.
     */
    webshops: DataRetentionWebshopEntry[];
};

export type DataRetentionWebshopEntry = {
    id: string;
    name: string;
    recordCategories: RecordCategory[];
};

/**
 * Record categories of the platform, an organization and its groups.
 * Groups of an event of the platform belong to the platform. In userMode organization, everything belongs to the organization.
 */
export function buildDataRetentionContext({
    platformCategories,
    organizationCategories,
    groups,
    eventTypes = [],
    webshops = [],
}: {
    platformCategories: RecordCategory[];
    organizationCategories: RecordCategory[];
    groups: { recordCategories: RecordCategory[]; isPlatformEvent: boolean }[];
    eventTypes?: { id: string; name: string }[];
    webshops?: DataRetentionWebshopEntry[];
}): DataRetentionContext {
    const isPlatformMode = STAMHOOFD.userMode === 'platform';
    const platformOwner: DataRetentionRecordCategoryEntry['owner'] = isPlatformMode
        ? DataRetentionOwner.Platform
        : DataRetentionOwner.Organization;

    return {
        recordCategories: [
            ...(isPlatformMode ? platformCategories : []).map((category) => ({
                category,
                owner: platformOwner,
            })),
            ...organizationCategories.map((category) => ({
                category,
                owner: DataRetentionOwner.Organization as const,
            })),
            ...groups.flatMap((group) =>
                group.recordCategories.map((category) => ({
                    category,
                    owner: group.isPlatformEvent ? platformOwner : DataRetentionOwner.Organization,
                })),
            ),
        ],
        // In Stamhoofd itself there are no types of events
        eventTypes: isPlatformMode ? eventTypes : [],
        webshops,
    };
}

/**
 * The record categories whose answers are stored on orders of this webshop: on the checkout, and per cart item for products.
 * Without products (e.g. a preview of the webshop), only the categories of the checkout.
 */
export function getDataRetentionWebshopEntry(webshop: {
    id: string;
    meta: { name: string; allRecordCategories: RecordCategory[] };
    products?: { customerSettings: { recordCategory: RecordCategory | null } | null }[];
}): DataRetentionWebshopEntry {
    return {
        id: webshop.id,
        name: webshop.meta.name,
        recordCategories: [
            ...webshop.meta.allRecordCategories,
            ...(webshop.products ?? []).flatMap((product) =>
                product.customerSettings?.recordCategory ? [product.customerSettings.recordCategory] : [],
            ),
        ],
    };
}

function findOrderRecordCategory(
    context: DataRetentionContext,
    key: string,
): { webshop: DataRetentionWebshopEntry; category: RecordCategory } | null {
    const parsed = parseOrderRecordCategoryKey(key);
    if (!parsed) {
        return null;
    }
    const webshop = context.webshops.find((w) => w.id === parsed.webshopId);
    if (!webshop) {
        return null;
    }
    const search = (category: RecordCategory): RecordCategory | null => {
        if (category.id === parsed.categoryId) {
            return category;
        }
        for (const child of category.childCategories) {
            const found = search(child);
            if (found) {
                return found;
            }
        }
        return null;
    };
    for (const category of webshop.recordCategories) {
        const found = search(category);
        if (found) {
            return { webshop, category: found };
        }
    }
    return null;
}

function isOrderField(value: string): value is DataRetentionOrderField {
    return (Object.values(DataRetentionOrderField) as string[]).includes(value);
}

type FoundCategory = {
    entry: DataRetentionRecordCategoryEntry;
    category: RecordCategory;
    parent: RecordCategory | null;
};

function findRecordCategory(
    context: DataRetentionContext,
    categoryId: string,
): FoundCategory | null {
    const search = (
        entry: DataRetentionRecordCategoryEntry,
        category: RecordCategory,
        parent: RecordCategory | null,
    ): FoundCategory | null => {
        if (category.id === categoryId) {
            return { entry, category, parent };
        }
        for (const child of category.childCategories) {
            const found = search(entry, child, category);
            if (found) {
                return found;
            }
        }
        return null;
    };

    for (const entry of context.recordCategories) {
        const found = search(entry, entry.category, null);
        if (found) {
            return found;
        }
    }
    return null;
}

function findRecord(
    context: DataRetentionContext,
    recordId: string,
): { entry: DataRetentionRecordCategoryEntry; category: RecordCategory } | null {
    const search = (category: RecordCategory): RecordCategory | null => {
        if (category.records.some((record) => record.id === recordId)) {
            return category;
        }
        for (const child of category.childCategories) {
            const found = search(child);
            if (found) {
                return found;
            }
        }
        return null;
    };

    for (const entry of context.recordCategories) {
        const category = search(entry.category);
        if (category) {
            return { entry, category };
        }
    }
    return null;
}

function isMemberField(value: string): value is DataRetentionMemberField {
    return (Object.values(DataRetentionMemberField) as string[]).includes(value);
}

function isStaticKey(value: string): value is DataRetentionKey {
    return (Object.values(DataRetentionKey) as string[]).includes(value);
}

/**
 * Whether the key exists: static keys always, record categories and records only when they are in the context.
 */
export function isKnownDataRetentionKey(key: string, context: DataRetentionContext): boolean {
    if (isStaticKey(key)) {
        return true;
    }
    if (key.startsWith(MEMBER_FIELD_PREFIX)) {
        return isMemberField(key.substring(MEMBER_FIELD_PREFIX.length));
    }
    if (key.startsWith(RECORD_CATEGORY_PREFIX)) {
        return !!findRecordCategory(context, key.substring(RECORD_CATEGORY_PREFIX.length));
    }
    if (key.startsWith(RECORD_PREFIX)) {
        return !!findRecord(context, key.substring(RECORD_PREFIX.length));
    }
    if (key.startsWith(EVENT_TYPE_PREFIX)) {
        const eventTypeId = key.substring(EVENT_TYPE_PREFIX.length);
        return context.eventTypes.some((type) => type.id === eventTypeId);
    }
    if (key.startsWith(ORDER_FIELD_PREFIX)) {
        return isOrderField(key.substring(ORDER_FIELD_PREFIX.length));
    }
    if (key.startsWith(ORDER_WEBSHOP_PREFIX)) {
        return !!findOrderRecordCategory(context, key);
    }
    if (key.startsWith(AUDIT_LOG_TYPE_PREFIX)) {
        const type = parseDataRetentionAuditLogTypeKey(key);
        return type !== null && !FixedRetentionAuditLogTypes.includes(type);
    }
    return false;
}

/**
 * The parent of a key. A record belongs to the category that holds it, a child category to its parent category,
 * and a top-level category to members. Null for the top of the tree, and for unknown keys.
 */
export function getDataRetentionParentKey(
    key: string,
    context: DataRetentionContext,
): string | null {
    if (isStaticKey(key)) {
        return STATIC_PARENTS[key] ?? null;
    }
    if (key.startsWith(MEMBER_FIELD_PREFIX)) {
        return DataRetentionKey.Members;
    }
    if (key.startsWith(RECORD_CATEGORY_PREFIX)) {
        const found = findRecordCategory(context, key.substring(RECORD_CATEGORY_PREFIX.length));
        if (!found) {
            return null;
        }
        return found.parent
            ? getDataRetentionRecordCategoryKey(found.parent.id)
            : DataRetentionKey.Members;
    }
    if (key.startsWith(RECORD_PREFIX)) {
        const found = findRecord(context, key.substring(RECORD_PREFIX.length));
        return found ? getDataRetentionRecordCategoryKey(found.category.id) : null;
    }
    if (key.startsWith(AUDIT_LOG_TYPE_PREFIX)) {
        return DataRetentionKey.AuditLogs;
    }
    if (key.startsWith(EVENT_TYPE_PREFIX)) {
        return DataRetentionKey.Events;
    }
    if (key.startsWith(ORDER_FIELD_PREFIX) || key.startsWith(ORDER_WEBSHOP_PREFIX)) {
        return DataRetentionKey.Orders;
    }
    return null;
}

/**
 * Who sets the term of this key. Null when the key does not exist.
 */
export function getDataRetentionOwner(
    key: string,
    userMode: 'platform' | 'organization',
    context: DataRetentionContext,
): DataRetentionOwner | null {
    if (!isKnownDataRetentionKey(key, context)) {
        return null;
    }
    if (userMode === 'organization') {
        return DataRetentionOwner.Organization;
    }
    if (key.startsWith(RECORD_CATEGORY_PREFIX)) {
        return findRecordCategory(context, key.substring(RECORD_CATEGORY_PREFIX.length))!.entry
            .owner;
    }
    if (key.startsWith(RECORD_PREFIX)) {
        return findRecord(context, key.substring(RECORD_PREFIX.length))!.entry.owner;
    }
    if (key.startsWith(MEMBER_FIELD_PREFIX) || key.startsWith(EVENT_TYPE_PREFIX)) {
        return DataRetentionOwner.Platform;
    }
    if (key.startsWith(ORDER_FIELD_PREFIX) || key.startsWith(ORDER_WEBSHOP_PREFIX)) {
        return DataRetentionOwner.Organization;
    }
    if (key.startsWith(AUDIT_LOG_TYPE_PREFIX)) {
        return DataRetentionOwner.Both;
    }

    switch (key as DataRetentionKey) {
        case DataRetentionKey.Members:
        case DataRetentionKey.MemberDeletion:
        case DataRetentionKey.Registrations:
        case DataRetentionKey.Events:
        case DataRetentionKey.WaitingLists:
        case DataRetentionKey.Invitations:
        case DataRetentionKey.Accounts:
            return DataRetentionOwner.Platform;
        case DataRetentionKey.Orders:
            return DataRetentionOwner.Organization;
        case DataRetentionKey.Payments:
        case DataRetentionKey.FiscalDocuments:
        case DataRetentionKey.OtherDocuments:
        case DataRetentionKey.Emails:
        case DataRetentionKey.AuditLogs:
            return DataRetentionOwner.Both;
    }
}

/**
 * Whether a level can set the term of this key: the platform (organizationId null) or an organization.
 */
export function canSetDataRetentionTerm(
    key: string,
    level: 'platform' | 'organization',
    userMode: 'platform' | 'organization',
    context: DataRetentionContext,
): boolean {
    const owner = getDataRetentionOwner(key, userMode, context);
    if (owner === null) {
        return false;
    }
    if (owner === DataRetentionOwner.Both) {
        return true;
    }
    return (
        owner ===
        (level === 'platform' ? DataRetentionOwner.Platform : DataRetentionOwner.Organization)
    );
}

/**
 * The stored term of a key, or undefined without a row.
 * The term after last checked of a key is returned for getDataRetentionReviewedLookupKey(key).
 */
export type DataRetentionTermLookup = (key: string) => number | null | undefined;

/**
 * The key under which a lookup returns the term after last checked (reviewedMonths) of a key. Never stored as a key:
 * it only lets one lookup carry both terms of a row.
 */
export function getDataRetentionReviewedLookupKey(key: string): string {
    return key + '@reviewed';
}

/**
 * The term that starts when the data was last checked (reviewedAt), set on the key itself. It is not inherited by children.
 * Null when there is none.
 */
export function getReviewedDataRetentionTerm(key: string, lookup: DataRetentionTermLookup): number | null {
    return lookup(getDataRetentionReviewedLookupKey(key)) ?? null;
}

/**
 * Whether the data of this key has a date when it was last checked: built-in data of members that is checked in a step of
 * the member portal, and answers to questions. Financial support is never marked as checked.
 */
export function canHaveReviewedDataRetentionTerm(key: string): boolean {
    if (key.startsWith(RECORD_CATEGORY_PREFIX) || key.startsWith(RECORD_PREFIX)) {
        return true;
    }
    return (
        key.startsWith(MEMBER_FIELD_PREFIX) &&
        key !== getDataRetentionMemberFieldKey(DataRetentionMemberField.FinancialSupport)
    );
}

/**
 * The term set on the key itself: the stored row, or else the default. Null means never, or for a child: no own term.
 */
export function getOwnDataRetentionTerm(
    key: string,
    lookup: DataRetentionTermLookup,
): number | null {
    const stored = lookup(key);
    if (stored !== undefined) {
        return stored;
    }
    return isStaticKey(key) ? (DEFAULT_MONTHS[key] ?? null) : null;
}

export function getDefaultDataRetentionTerm(key: string): number | null {
    return isStaticKey(key) ? (DEFAULT_MONTHS[key] ?? null) : null;
}

/**
 * The term that applies: the shortest on the path to the top of the tree.
 * A type of audit logs can also be longer than all audit logs. Null means never.
 */
export function getDataRetentionTerm(
    key: string,
    lookup: DataRetentionTermLookup,
    context: DataRetentionContext,
): number | null {
    const own = getOwnDataRetentionTerm(key, lookup);

    if (key.startsWith(AUDIT_LOG_TYPE_PREFIX)) {
        return own ?? getDataRetentionTerm(DataRetentionKey.AuditLogs, lookup, context);
    }

    const parent = getDataRetentionParentKey(key, context);
    if (parent === null) {
        return own;
    }
    return shortestTerm(own, getDataRetentionTerm(parent, lookup, context));
}

function shortestTerm(a: number | null, b: number | null): number | null {
    if (a === null) {
        return b;
    }
    if (b === null) {
        return a;
    }
    return Math.min(a, b);
}

/**
 * Whether the key needs a term. Top-level terms cannot be turned off, except full deletion of members.
 * Children without a term follow their parent.
 */
function isTermRequired(key: string, context: DataRetentionContext): boolean {
    if (key === (DataRetentionKey.MemberDeletion as string)) {
        return false;
    }
    return (
        getDataRetentionParentKey(key, context) === null && !key.startsWith(AUDIT_LOG_TYPE_PREFIX)
    );
}

/**
 * Validates the terms of these keys, with lookup returning the terms after the change.
 * Errors have the key as field, so a screen can show them below the right input.
 */
export function validateDataRetentionTerms(
    keys: string[],
    lookup: DataRetentionTermLookup,
    context: DataRetentionContext,
): SimpleErrors {
    const errors = new SimpleErrors();
    const checked = new Set(keys);

    // Full deletion depends on the term of members, so changing members can make it invalid
    if (checked.has(DataRetentionKey.Members)) {
        checked.add(DataRetentionKey.MemberDeletion);
    }

    for (const key of checked) {
        const error = validateDataRetentionTerm(key, lookup, context) ?? validateReviewedDataRetentionTerm(key, lookup);
        if (error) {
            errors.addError(error);
        }
    }
    return errors;
}

function validateDataRetentionTerm(
    key: string,
    lookup: DataRetentionTermLookup,
    context: DataRetentionContext,
): SimpleError | null {
    const months = getOwnDataRetentionTerm(key, lookup);

    if (months === null) {
        if (isTermRequired(key, context)) {
            return new SimpleError({
                code: 'invalid_field',
                field: key,
                message: 'A term is required',
                human: $t(
                    'Kies een termijn. Deze gegevens kunnen niet voor altijd bewaard worden.',
                ),
            });
        }
        return null;
    }

    if (!Number.isInteger(months) || months < 1 || months > DATA_RETENTION_MAXIMUM_MONTHS) {
        return new SimpleError({
            code: 'invalid_field',
            field: key,
            message: 'Invalid term',
            human: $t('Kies een termijn tussen 1 maand en 100 jaar.'),
        });
    }

    const minimum = isStaticKey(key) ? MINIMUM_MONTHS[key] : undefined;
    if (minimum !== undefined && months < minimum) {
        return new SimpleError({
            code: 'invalid_field',
            field: key,
            message: 'Term is shorter than the minimum',
            human: $t('Deze gegevens moeten minstens {minimum} bewaard blijven.', {
                minimum: formatDataRetentionMonths(minimum),
            }),
        });
    }

    if (key === (DataRetentionKey.MemberDeletion as string)) {
        const anonymize = getDataRetentionTerm(DataRetentionKey.Members, lookup, context);
        if (anonymize === null || months < anonymize) {
            return new SimpleError({
                code: 'invalid_field',
                field: key,
                message: 'Deleting members cannot be sooner than anonymizing them',
                human: $t('Leden volledig verwijderen kan niet sneller dan anonimiseren.'),
            });
        }
        return null;
    }

    if (key.startsWith(AUDIT_LOG_TYPE_PREFIX)) {
        return null;
    }

    const parent = getDataRetentionParentKey(key, context);
    if (parent !== null) {
        const parentTerm = getDataRetentionTerm(parent, lookup, context);
        if (parentTerm !== null && months > parentTerm) {
            return new SimpleError({
                code: 'invalid_field',
                field: key,
                message: 'Term is longer than the term of its parent',
                human: $t(
                    'Kies een termijn van maximaal {maximum}. Dit gegeven kan enkel sneller gewist worden.',
                    { maximum: formatDataRetentionMonths(parentTerm) },
                ),
            });
        }
    }
    return null;
}

/**
 * The term after last checked is only an extra limit on the own term of the key: never longer, and not without it.
 */
function validateReviewedDataRetentionTerm(key: string, lookup: DataRetentionTermLookup): SimpleError | null {
    const reviewed = getReviewedDataRetentionTerm(key, lookup);
    if (reviewed === null) {
        return null;
    }
    if (!canHaveReviewedDataRetentionTerm(key)) {
        return new SimpleError({
            code: 'invalid_field',
            field: key,
            message: 'This data has no date when it was last checked',
            human: $t('Voor deze gegevens kan je geen termijn na laatst nagekeken instellen.'),
        });
    }
    const months = getOwnDataRetentionTerm(key, lookup);
    if (months === null) {
        return new SimpleError({
            code: 'invalid_field',
            field: key,
            message: 'A term after last checked needs a term after the last registration',
            human: $t('Een termijn na laatst nagekeken kan enkel samen met een termijn na de laatste inschrijving.'),
        });
    }
    if (!Number.isInteger(reviewed) || reviewed < 1 || reviewed > DATA_RETENTION_MAXIMUM_MONTHS) {
        return new SimpleError({
            code: 'invalid_field',
            field: key,
            message: 'Invalid term',
            human: $t('Kies een termijn tussen 1 maand en 100 jaar.'),
        });
    }
    if (reviewed > months) {
        return new SimpleError({
            code: 'invalid_field',
            field: key,
            message: 'The term after last checked is longer than the term after the last registration',
            human: $t('De termijn na laatst nagekeken mag niet langer zijn dan de termijn na de laatste inschrijving.'),
        });
    }
    return null;
}

export function getDataRetentionOrderFieldName(orderField: DataRetentionOrderField): string {
    switch (orderField) {
        case DataRetentionOrderField.EmailAddress:
            return $t('E-mailadres');
        case DataRetentionOrderField.Phone:
            return $t('Telefoonnummer');
        case DataRetentionOrderField.Address:
            return $t('Adres');
        case DataRetentionOrderField.BirthDay:
            return $t('Geboortedatum');
        case DataRetentionOrderField.Gender:
            return $t('Geslacht');
    }
}

export function getDataRetentionMemberFieldName(memberField: DataRetentionMemberField): string {
    switch (memberField) {
        case DataRetentionMemberField.FinancialSupport:
            return $t('Financiële ondersteuning');
        case DataRetentionMemberField.Gender:
            return $t('Geslacht');
        case DataRetentionMemberField.BirthDay:
            return $t('Geboortedatum');
        case DataRetentionMemberField.NationalRegisterNumber:
            return $t('Rijksregisternummer');
        case DataRetentionMemberField.Parents:
            return $t('Ouders');
        case DataRetentionMemberField.Phone:
            return $t('Telefoonnummer');
        case DataRetentionMemberField.EmailAddress:
            return $t('E-mailadres');
        case DataRetentionMemberField.Address:
            return $t('Adres');
        case DataRetentionMemberField.EmergencyContacts:
            return $t('Noodcontactpersonen');
        case DataRetentionMemberField.UitpasNumber:
            return $t('UiTPAS-nummer');
    }
}

/**
 * Describes the key for administrators, e.g. in the audit log.
 */
export function getDataRetentionTermName(key: string, context: DataRetentionContext): string {
    if (isStaticKey(key)) {
        switch (key) {
            case DataRetentionKey.Members:
                return $t('Leden anonimiseren');
            case DataRetentionKey.MemberDeletion:
                return $t('Leden volledig verwijderen');
            case DataRetentionKey.Registrations:
                return $t('Inschrijvingen');
            case DataRetentionKey.Events:
                return $t('Inschrijvingen voor activiteiten');
            case DataRetentionKey.WaitingLists:
                return $t('Wachtlijsten');
            case DataRetentionKey.Invitations:
                return $t('Uitnodigingen');
            case DataRetentionKey.Orders:
                return $t('Bestellingen');
            case DataRetentionKey.Payments:
                return $t('Betalingen, facturen en aanrekeningen');
            case DataRetentionKey.FiscalDocuments:
                return $t('Fiscale attesten');
            case DataRetentionKey.OtherDocuments:
                return $t('Andere documenten');
            case DataRetentionKey.Emails:
                return $t('E-mails');
            case DataRetentionKey.AuditLogs:
                return $t('Logboek');
            case DataRetentionKey.Accounts:
                return $t('Accounts');
        }
    }
    if (key.startsWith(MEMBER_FIELD_PREFIX)) {
        const memberField = key.substring(MEMBER_FIELD_PREFIX.length);
        if (isMemberField(memberField)) {
            return getDataRetentionMemberFieldName(memberField);
        }
    }
    if (key.startsWith(RECORD_CATEGORY_PREFIX)) {
        const found = findRecordCategory(context, key.substring(RECORD_CATEGORY_PREFIX.length));
        if (found) {
            return found.category.name.toString();
        }
    }
    if (key.startsWith(RECORD_PREFIX)) {
        const recordId = key.substring(RECORD_PREFIX.length);
        const found = findRecord(context, recordId);
        const record = found?.category.records.find((r) => r.id === recordId);
        if (record) {
            return record.name.toString();
        }
    }
    if (key.startsWith(EVENT_TYPE_PREFIX)) {
        const eventTypeId = key.substring(EVENT_TYPE_PREFIX.length);
        const type = context.eventTypes.find((t) => t.id === eventTypeId);
        if (type) {
            return type.name;
        }
    }
    if (key.startsWith(ORDER_FIELD_PREFIX)) {
        const orderField = key.substring(ORDER_FIELD_PREFIX.length);
        if (isOrderField(orderField)) {
            return getDataRetentionOrderFieldName(orderField);
        }
    }
    const auditLogType = parseDataRetentionAuditLogTypeKey(key);
    if (auditLogType) {
        return getAuditLogTypeName(auditLogType);
    }
    const orderCategory = findOrderRecordCategory(context, key);
    if (orderCategory) {
        return orderCategory.webshop.name + ' › ' + orderCategory.category.name.toString();
    }
    return key;
}

export function formatDataRetentionMonths(months: number | null): string {
    if (months === null) {
        return $t('Nooit');
    }
    if (months > 0 && months % 12 === 0) {
        return Formatter.pluralText(months / 12, $t('jaar'), $t('jaar'));
    }
    return Formatter.pluralText(months, $t('maand'), $t('maanden'));
}

/**
 * A stored term of one key on one level. months null means never, or for a child: no own term.
 *
 * NumberDecoder instead of IntegerDecoder, because IntegerDecoder reads '3abc' as 3: validation rejects anything that is not a whole number.
 */
export class DataRetentionTerm extends AutoEncoder {
    @field({ decoder: StringDecoder })
    key: string;

    @field({ decoder: NumberDecoder, nullable: true })
    months: number | null = null;

    /**
     * A second term that starts when the data was last checked, e.g. by a member in the member portal. Whichever passes
     * first applies. Null when there is none.
     */
    @field({ decoder: NumberDecoder, nullable: true })
    reviewedMonths: number | null = null;
}

/**
 * The stored terms that apply to a level. An organization within a platform also gets the terms that the platform owns,
 * because they apply to the data of the organization and are the upper limit for its own terms.
 * Terms that both levels set (DataRetentionOwner.Both) are only included for the level itself: they are about other data.
 */
export class DataRetentionSettings extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(DataRetentionTerm) })
    platformTerms: DataRetentionTerm[] = [];

    @field({ decoder: new ArrayDecoder(DataRetentionTerm) })
    organizationTerms: DataRetentionTerm[] = [];

    /**
     * changes are applied on top, to validate before saving.
     */
    getLookup(changes: DataRetentionTerm[] = []): DataRetentionTermLookup {
        const map = new Map<string, number | null>();
        for (const term of [...this.platformTerms, ...this.organizationTerms, ...changes]) {
            map.set(term.key, term.months);
            map.set(getDataRetentionReviewedLookupKey(term.key), term.reviewedMonths);
        }
        return (key) => map.get(key);
    }
}
