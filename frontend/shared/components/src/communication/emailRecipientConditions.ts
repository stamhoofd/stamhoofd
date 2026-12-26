import type { StamhoofdFilter } from '@stamhoofd/structures';
import { getOrganizationSearchFilter, getReceivableBalanceTypeName, GroupType, isEqualFilter, OrderStatus, ReceivableBalanceType } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { Formatter } from '@stamhoofd/utility';
import type { UIFilterBuilder } from '../filters/UIFilter';
import type { UIFilterPillData } from '../filters/UIFilterPillData';
import type { RecipientObject } from './recipientObjects';
import { maxVisibleObjects, summarizeObjects } from './recipientObjects';

/**
 * The objects a stored recipient filter refers to by id. A table stores the id of its group, period or webshop without
 * a name, so it is looked up when the email is shown. Null when the object is not known here.
 */
export type RecipientFilterObjects = {
    group: (id: string) => RecipientObject | null;
    period: (id: string) => RecipientObject | null;
    webshop: (id: string) => RecipientObject | null;
    template: (id: string) => RecipientObject | null;
    tag: (id: string) => RecipientObject | null;
    responsibility: (id: string) => RecipientObject | null;
    member: (id: string) => RecipientObject | null;
    /** The member of a registration. */
    registration: (id: string) => RecipientObject | null;
    /** The customer of an order. */
    order: (id: string) => RecipientObject | null;
};

/** The objects a table can be limited to, or the rows that were selected one by one. */
export type RecipientSourceKind = 'selection' | 'group' | 'period' | 'webshop' | 'template' | 'tag';

/**
 * The pill of a condition, with the objects when a table is limited to them: that condition can be shown as the table
 * the recipients come from instead.
 */
export type RecipientConditionPill = UIFilterPillData & {
    source?: { kind: RecipientSourceKind; objects: RecipientObject[] };
};

export type RecipientConditionContext = {
    objects: RecipientFilterObjects;
    /** The organization the email belongs to: a condition on this organization says nothing new. */
    organizationId: string | null;
    /** The email belongs to another organization than the one that is open, such as in the admin app: its webshops and documents are not known here, but they can exist. */
    isOtherOrganization?: boolean;
    /** The filters of the organizations table: members can be selected by the organizations they have a responsibility in. */
    organizationBuilder?: UIFilterBuilder;
};

/**
 * The pills of the conditions a table or the email composer added to the filter by itself, and the rest of the filter
 * for the filters of the table to read. The rest keeps its shape, so those filters read it like they do in the table.
 */
export type ImplicitRecipientConditions = {
    pills: RecipientConditionPill[];
    rest: StamhoofdFilter | null;
};

/**
 * Reads one condition. Returns its pills, an empty list for a condition that needs no pill (such as “not deleted”),
 * or null when this reader does not know the condition.
 */
export type ConditionReader = (key: string, value: unknown, context: RecipientConditionContext) => RecipientConditionPill[] | null;

type FilterObject = Record<string, unknown>;

export function isFilterObject(filter: unknown): filter is FilterObject {
    return typeof filter === 'object' && filter !== null && !Array.isArray(filter) && !(filter instanceof Date);
}

function createPill(data: Pick<UIFilterPillData, 'icon' | 'name' | 'operator' | 'value'>): RecipientConditionPill {
    return { ...data, visuals: [], interactive: [] };
}

/**
 * The ids of a condition on one id (`'a'`, `{ $eq: 'a' }`) or on a list of ids (`{ $in: ['a', 'b'] }`).
 * A value picked in a filter of a table is stored with its name and is not read here.
 */
export function readIds(value: unknown): string[] | null {
    if (typeof value === 'string') {
        return [value];
    }
    if (!isFilterObject(value)) {
        return null;
    }
    const keys = Object.keys(value);
    if (keys.length !== 1) {
        return null;
    }
    if (keys[0] === '$eq' && typeof value.$eq === 'string') {
        return [value.$eq];
    }
    if (keys[0] === '$in' && Array.isArray(value.$in) && value.$in.length > 0 && value.$in.every(id => typeof id === 'string')) {
        return value.$in as string[];
    }
    return null;
}

export function isNull(value: unknown): boolean {
    return value === null || (isFilterObject(value) && Object.keys(value).length === 1 && value.$eq === null);
}

export function isNotNull(value: unknown): boolean {
    return isFilterObject(value) && Object.keys(value).length === 1 && value.$neq === null;
}

/**
 * The objects that are known, and as last one how many are not, such as “2 onbekende groepen” for deleted groups.
 */
export function getObjects(ids: string[], getObject: (id: string) => RecipientObject | null, unknown: { singular: string; plural: string }): RecipientObject[] {
    const known = ids.map(getObject).filter(object => object !== null);
    const amount = ids.length - known.length;
    const objects = known.filter((object, index) => !object.memberId || known.findIndex(other => other.memberId === object.memberId) === index);
    if (amount > 0) {
        objects.push({ name: amount === 1 ? unknown.singular : Formatter.pluralText(amount, unknown.singular, unknown.plural), unknownAmount: amount });
    }
    return objects;
}

function createSourcePill(kind: RecipientSourceKind, icon: string, objects: RecipientObject[]): RecipientConditionPill {
    return {
        // A name keeps its own capitals
        ...createPill({ icon, name: objects[0]?.unknownAmount ? Formatter.capitalizeFirstLetter(summarizeObjects(objects)) : summarizeObjects(objects) }),
        allValues: objects.length > maxVisibleObjects ? [objects] : undefined,
        source: { kind, objects },
    };
}

function createGroupPill(ids: string[], context: RecipientConditionContext) {
    return createSourcePill('group', 'group', getObjects(ids, context.objects.group, { singular: $t('onbekende groep'), plural: $t('onbekende groepen') }));
}

function createPeriodPill(ids: string[], context: RecipientConditionContext) {
    return createSourcePill('period', 'calendar', getObjects(ids, context.objects.period, { singular: $t('onbekend werkjaar'), plural: $t('onbekende werkjaren') }));
}

function createWebshopPill(ids: string[], context: RecipientConditionContext) {
    return createSourcePill('webshop', 'basket', getObjects(ids, context.objects.webshop, context.isOtherOrganization ? { singular: $t('webshop'), plural: $t('webshops') } : { singular: $t('onbekende webshop'), plural: $t('onbekende webshops') }));
}

/**
 * The most selected rows to look up the names of, which is one request.
 */
const maxNamedRows = 100;

/**
 * The ids of a condition on the rows of a table. A large selection is stored as several lists of ids.
 */
function readRowIds(key: string, value: unknown): string[] | null {
    if (key === 'id') {
        // The list is empty when none of the selected rows match the search of the table
        if (!isFilterObject(value) || Object.keys(value).length !== 1 || !Array.isArray(value.$in) || !value.$in.every(id => typeof id === 'string')) {
            return null;
        }
        return value.$in;
    }
    if (key === '$or' && Array.isArray(value) && value.length > 0) {
        const parts = value.map(part => isFilterObject(part) && Object.keys(part).length === 1 && 'id' in part ? readRowIds('id', part.id) : null);
        return parts.every(part => part !== null) ? parts.flat() : null;
    }
    return null;
}

/**
 * The rows the administrator selected in the table, or left out of “select all”.
 */
function createSelectionReader({ count, getRow, unknownRow }: Pick<RecipientTypeConditions, 'count' | 'getRow' | 'unknownRow'>): ConditionReader {
    const getRows = (ids: string[], context: RecipientConditionContext) => {
        if (!getRow || !unknownRow || ids.length > maxNamedRows) {
            return null;
        }
        // Without any name, such as for an admin who cannot read the orders, the number of rows says more
        const isKnown = ids.map(id => getRow(id, context)).some(row => row !== null);
        return isKnown ? getObjects(ids, id => getRow(id, context), unknownRow) : null;
    };

    return (key, value, context) => {
        const selected = readRowIds(key, value);
        if (selected !== null) {
            const rows = getRows(selected, context);
            if (rows) {
                return [createSourcePill('selection', 'success', rows)];
            }
            return [createPill({ icon: 'success', name: $t('{count} geselecteerd', { count: count(selected.length) }) })];
        }
        if (key === '$not' && isFilterObject(value) && Object.keys(value).length === 1) {
            const [excludedKey] = Object.keys(value);
            const excluded = readRowIds(excludedKey, value[excludedKey]);
            if (excluded !== null) {
                const rows = getRows(excluded, context);
                return [{ ...createPill({ icon: 'canceled', name: $t('{count} uitgezonderd', { count: count(excluded.length) }) }), allValues: rows ? [rows] : undefined }];
            }
        }
        return null;
    };
}

/**
 * The registration a members table requires: in its group, its period and its organization.
 * @param registration The conditions on one registration of the member.
 */
function readRequiredRegistration(registration: unknown, context: RecipientConditionContext): RecipientConditionPill[] | null {
    if (!isFilterObject(registration)) {
        return null;
    }
    const pills: RecipientConditionPill[] = [];
    for (const [key, value] of Object.entries(registration)) {
        if (key === 'groupId' || key === 'periodId') {
            const ids = readIds(value);
            if (!ids) {
                return null;
            }
            pills.push(key === 'groupId' ? createGroupPill(ids, context) : createPeriodPill(ids, context));
            continue;
        }
        if (key === 'organizationId' && value === context.organizationId) {
            continue;
        }
        // Members that are only on a waiting list or in an activity are no members of the period
        if (key === 'group' && isFilterObject(value) && Object.keys(value).length === 1 && value.type === GroupType.Membership) {
            continue;
        }
        return null;
    }
    // Only a condition that names a group or period is one of a table
    return pills.length > 0 ? pills : null;
}

const readMemberCondition: ConditionReader = (key, value, context) => {
    if (key === 'registrations' && isFilterObject(value) && Object.keys(value).length === 1 && '$elemMatch' in value) {
        return readRequiredRegistration(value.$elemMatch, context);
    }
    return null;
};

const readRegistrationCondition: ConditionReader = (key, value, context) => {
    if (key === 'groupId' || key === 'periodId') {
        const ids = readIds(value);
        if (!ids) {
            return null;
        }
        return [key === 'groupId' ? createGroupPill(ids, context) : createPeriodPill(ids, context)];
    }
    if (key === 'organizationId' && value === context.organizationId) {
        return [];
    }
    if (key === 'deactivatedAt' && value === null) {
        return [];
    }
    // The group of the registration is not deleted
    if (key === 'group' && isFilterObject(value) && Object.keys(value).length === 1 && isFilterObject(value.$elemMatch) && Object.keys(value.$elemMatch).length === 1 && value.$elemMatch.deletedAt === null) {
        return [];
    }
    // The members of a group of another organization need a registration with this organization
    if (key === 'member' && isFilterObject(value) && Object.keys(value).length === 1 && 'registrations' in value) {
        // The period is about the membership of the member, not about the registration itself
        return readMemberCondition('registrations', value.registrations, context)?.map(pill => ({ ...pill, namePrefix: $t('%1PM'), source: undefined })) ?? null;
    }
    return null;
};

const readOrderCondition: ConditionReader = (key, value, context) => {
    if (key === 'webshopId') {
        const ids = readIds(value);
        return ids ? [createWebshopPill(ids, context)] : null;
    }
    if (key === 'status' && isFilterObject(value) && Object.keys(value).length === 1 && value.$neq === OrderStatus.Deleted) {
        return [];
    }
    return null;
};

const readDiscountCodeCondition: ConditionReader = (key, value, context) => {
    if (key === 'webshopId') {
        const ids = readIds(value);
        return ids ? [createWebshopPill(ids, context)] : null;
    }
    return null;
};

const readDocumentCondition: ConditionReader = (key, value, context) => {
    if (key === 'templateId') {
        const ids = readIds(value);
        return ids ? [createSourcePill('template', 'file-filled', getObjects(ids, context.objects.template, context.isOtherOrganization ? { singular: $t('document'), plural: $t('documenten') } : { singular: $t('onbekend document'), plural: $t('onbekende documenten') }))] : null;
    }
    return null;
};

function isReceivableBalanceType(value: unknown): value is ReceivableBalanceType {
    return typeof value === 'string' && Object.values(ReceivableBalanceType).includes(value as ReceivableBalanceType);
}

/**
 * The table and its filters each limit the type of the outstanding balances (members, accounts or organizations), so the
 * conditions are combined into one pill with the types that are left. The type the composer adds is already taken out.
 */
function createReceivableBalanceTypeConditions(): Pick<RecipientTypeConditions, 'readers' | 'getCombinedPills'> {
    let types: ReceivableBalanceType[] | null = null;
    const limit = (isAllowed: (type: ReceivableBalanceType) => boolean): RecipientConditionPill[] => {
        types = (types ?? Object.values(ReceivableBalanceType)).filter(isAllowed);
        return [];
    };

    const reader: ConditionReader = (key, value) => {
        if (key !== 'objectType') {
            return null;
        }
        if (isReceivableBalanceType(value)) {
            return limit(type => type === value);
        }
        if (!isFilterObject(value) || Object.keys(value).length !== 1) {
            return null;
        }
        const { $eq, $in } = value;
        if (isReceivableBalanceType($eq)) {
            return limit(type => type === $eq);
        }
        if (Array.isArray($in) && $in.every(isReceivableBalanceType)) {
            return limit(type => $in.includes(type));
        }
        return null;
    };

    return {
        readers: [reader],
        getCombinedPills: () => {
            if (types === null) {
                return [];
            }
            const names = Formatter.uniqueArray(types.map(type => Formatter.capitalizeFirstLetter(getReceivableBalanceTypeName(type))));
            return [createPill({ icon: 'label', name: $t('%1B'), operator: $t('%1q'), value: names.join(', ') || $t('Geen') })];
        },
    };
}

export function createSearchPill(search: string): UIFilterPillData {
    return { icon: 'search', name: `“${search}”`, visuals: [], interactive: [] };
}

/**
 * The search in the organizations table, when it is stored as a filter on the organizations.
 */
function readOrganizationSearch(filter: unknown): string | null {
    if (!Array.isArray(filter) || !isFilterObject(filter[0]) || !isFilterObject(filter[0].name)) {
        return null;
    }
    const search = filter[0].name.$contains;
    if (typeof search !== 'string' || !isEqualFilter(getOrganizationSearchFilter(search), { $or: filter })) {
        return null;
    }
    return search;
}

const readOrganizationCondition: ConditionReader = (key, value, context) => {
    if (key === '$or') {
        const search = readOrganizationSearch(value);
        return search !== null ? [createSearchPill(search.trim())] : null;
    }
    if (key === 'tags') {
        const ids = readIds(value);
        if (!ids) {
            return null;
        }
        return [createSourcePill('tag', 'company', getObjects(ids, context.objects.tag, { singular: $t('onbekende tag'), plural: $t('onbekende tags') }))];
    }
    return null;
};

type RecipientTypeConditions = {
    /** How many rows are selected, such as “3 leden”. */
    count: (amount: number) => string;
    /** Looks up a selected row, when its name says who gets the email. */
    getRow?: (id: string, context: RecipientConditionContext) => RecipientObject | null;
    /** How to call a selected row that does not exist anymore. */
    unknownRow?: { singular: string; plural: string };
    readers: ConditionReader[];
    /** Pills for conditions the readers combine, read after the whole filter. */
    getCombinedPills?: () => RecipientConditionPill[];
};

function getTypeConditions(type: EmailRecipientFilterType): RecipientTypeConditions {
    switch (type) {
        case EmailRecipientFilterType.Members:
        case EmailRecipientFilterType.MemberParents:
        case EmailRecipientFilterType.MemberUnverified:
            return { count: amount => Formatter.pluralText(amount, $t('lid'), $t('leden')), getRow: (id, context) => context.objects.member(id), unknownRow: { singular: $t('onbekend lid'), plural: $t('onbekende leden') }, readers: [readMemberCondition] };
        case EmailRecipientFilterType.RegistrationMembers:
        case EmailRecipientFilterType.RegistrationParents:
        case EmailRecipientFilterType.RegistrationUnverified:
            return { count: amount => Formatter.pluralText(amount, $t('lid'), $t('leden')), getRow: (id, context) => context.objects.registration(id), unknownRow: { singular: $t('onbekend lid'), plural: $t('onbekende leden') }, readers: [readRegistrationCondition] };
        case EmailRecipientFilterType.Orders:
            return { count: amount => Formatter.pluralText(amount, $t('bestelling'), $t('bestellingen')), getRow: (id, context) => context.objects.order(id), unknownRow: { singular: $t('onbekende bestelling'), plural: $t('onbekende bestellingen') }, readers: [readOrderCondition] };
        case EmailRecipientFilterType.ReceivableBalances:
            return { count: amount => Formatter.pluralText(amount, $t('openstaand bedrag'), $t('openstaande bedragen')), ...createReceivableBalanceTypeConditions() };
        case EmailRecipientFilterType.Documents:
            return { count: amount => Formatter.pluralText(amount, $t('document'), $t('documenten')), readers: [readDocumentCondition] };
        case EmailRecipientFilterType.Organizations:
            return { count: amount => Formatter.pluralText(amount, $t('%78'), $t('verenigingen')), readers: [readOrganizationCondition] };
        case EmailRecipientFilterType.WebshopDiscountCodes:
            return { count: amount => Formatter.pluralText(amount, $t('kortingscode'), $t('kortingscodes')), readers: [readDiscountCodeCondition] };
        case EmailRecipientFilterType.Payment:
            return { count: amount => Formatter.pluralText(amount, $t('betaling'), $t('betalingen')), readers: [] };
        case EmailRecipientFilterType.PaymentOrganization:
            return { count: amount => Formatter.pluralText(amount, $t('betaling'), $t('betalingen')), readers: [] };
    }
    // A type added by a newer version
    return { count: amount => amount.toString(), readers: [] };
}

function readCondition(key: string, value: unknown, readers: ConditionReader[], context: RecipientConditionContext): RecipientConditionPill[] | null {
    for (const reader of readers) {
        const pills = reader(key, value, context);
        if (pills !== null) {
            return pills;
        }
    }
    return null;
}

export function readFilter(filter: unknown, readers: ConditionReader[], context: RecipientConditionContext): ImplicitRecipientConditions {
    if (Array.isArray(filter)) {
        return readAll(filter, readers, context);
    }
    if (!isFilterObject(filter)) {
        return { pills: [], rest: filter as StamhoofdFilter };
    }

    // The keys of one object all have to match, like the filters of an $and
    const pills: RecipientConditionPill[] = [];
    const rest: FilterObject = {};
    for (const [key, value] of Object.entries(filter)) {
        if (key === '$and') {
            const nested = readFilter(value, readers, context);
            pills.push(...nested.pills);
            if (nested.rest !== null) {
                rest.$and = nested.rest;
            }
            continue;
        }
        const read = readCondition(key, value, readers, context);
        if (read === null) {
            rest[key] = value;
            continue;
        }
        pills.push(...read);
    }

    const keys = Object.keys(rest);
    if (keys.length === 0) {
        return { pills, rest: null };
    }
    // An $and with one filter left is that filter
    if (keys.length === 1 && Array.isArray(rest.$and) && rest.$and.length === 1) {
        return { pills, rest: rest.$and[0] as StamhoofdFilter };
    }
    return { pills, rest: rest as StamhoofdFilter };
}

function readAll(filters: unknown[], readers: ConditionReader[], context: RecipientConditionContext): ImplicitRecipientConditions {
    const pills: RecipientConditionPill[] = [];
    const rest: StamhoofdFilter[] = [];
    for (const filter of filters) {
        const read = readFilter(filter, readers, context);
        pills.push(...read.pills);
        if (read.rest !== null) {
            rest.push(read.rest);
        }
    }
    return { pills, rest: rest.length === 0 ? null : rest };
}

/**
 * Splits the stored filter of an email recipient type in the conditions the table or the composer added by itself
 * (as pills) and the filters the administrator chose (the rest).
 */
export function readImplicitRecipientConditions(type: EmailRecipientFilterType, filter: StamhoofdFilter | null, context: RecipientConditionContext): ImplicitRecipientConditions {
    if (filter === null || filter === undefined) {
        return { pills: [], rest: null };
    }
    const { count, getRow, unknownRow, readers, getCombinedPills } = getTypeConditions(type);
    const { pills, rest } = readFilter(filter, [createSelectionReader({ count, getRow, unknownRow }), ...readers], context);
    return { pills: [...pills, ...(getCombinedPills?.() ?? [])], rest };
}
