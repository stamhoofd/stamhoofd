import type { StamhoofdFilter } from '@stamhoofd/structures';
import { getReceivableBalanceTypeName, GroupType, OrderStatus, ReceivableBalanceType } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import type { UIFilterPillData } from '../filters/UIFilterPillData';

/**
 * Names of the objects a stored recipient filter refers to by id. A table stores the id of its group, period or webshop
 * without a name, so the name is looked up when the email is shown. Null when the object is not known here.
 */
export type RecipientFilterNames = {
    group: (id: string) => string | null;
    period: (id: string) => string | null;
    webshop: (id: string) => string | null;
    tag: (id: string) => string | null;
    responsibility: (id: string) => string | null;
};

export type RecipientConditionContext = {
    names: RecipientFilterNames;
    /** The organization the email belongs to: a condition on this organization says nothing new. */
    organizationId: string | null;
    /** The pills of a filter on organizations inside a filter on members, such as the organizations of a responsibility. */
    getOrganizationPills?: (filter: StamhoofdFilter) => UIFilterPillData[];
};

/**
 * The pills of the conditions a table or the email composer added to the filter by itself, and the rest of the filter
 * for the filters of the table to read. The rest keeps its shape, so those filters read it like they do in the table.
 */
export type ImplicitRecipientConditions = {
    pills: UIFilterPillData[];
    rest: StamhoofdFilter | null;
};

/**
 * Reads one condition. Returns its pills, an empty list for a condition that needs no pill (such as “not deleted”),
 * or null when this reader does not know the condition.
 */
type ConditionReader = (key: string, value: unknown, context: RecipientConditionContext) => UIFilterPillData[] | null;

type FilterObject = Record<string, unknown>;

function isFilterObject(filter: unknown): filter is FilterObject {
    return typeof filter === 'object' && filter !== null && !Array.isArray(filter) && !(filter instanceof Date);
}

function createPill(data: Pick<UIFilterPillData, 'icon' | 'name' | 'operator' | 'value'>): UIFilterPillData {
    return { ...data, visuals: [], interactive: [] };
}

/**
 * The ids of a condition on one id (`'a'`, `{ $eq: 'a' }`) or on a list of ids (`{ $in: ['a', 'b'] }`).
 * A value picked in a filter of a table is stored with its name and is not read here.
 */
function readIds(value: unknown): string[] | null {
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

function isNull(value: unknown): boolean {
    return value === null || (isFilterObject(value) && Object.keys(value).length === 1 && value.$eq === null);
}

function isNotNull(value: unknown): boolean {
    return isFilterObject(value) && Object.keys(value).length === 1 && value.$neq === null;
}

/**
 * All names of the objects: the pill is read-only, so no popover shows the ones that do not fit. An object that is not
 * known here, such as a deleted group, is counted after the names.
 * @param countUnknown How many objects have no name, such as “2 onbekende groepen”.
 */
function describeObjects(ids: string[], getName: (id: string) => string | null, countUnknown: (amount: number) => string): string {
    const names = ids.map(getName).filter(name => name !== null);
    const unknown = ids.length - names.length;
    return [...names, ...(unknown > 0 ? [countUnknown(unknown)] : [])].join(', ');
}

function createGroupPill(ids: string[], context: RecipientConditionContext) {
    return createPill({
        icon: 'group',
        name: Formatter.capitalizeFirstLetter($t('%14Z')),
        operator: $t('%1q'),
        value: describeObjects(ids, context.names.group, amount => Formatter.pluralText(amount, $t('onbekende groep'), $t('onbekende groepen'))),
    });
}

function createPeriodPill(ids: string[], context: RecipientConditionContext) {
    return createPill({
        icon: 'calendar',
        name: $t('%7Z'),
        operator: $t('%1q'),
        value: describeObjects(ids, context.names.period, amount => Formatter.pluralText(amount, $t('onbekend werkjaar'), $t('onbekende werkjaren'))),
    });
}

function createWebshopPill(ids: string[], context: RecipientConditionContext) {
    return createPill({
        icon: 'basket',
        name: $t('%2N'),
        operator: $t('%1q'),
        value: describeObjects(ids, context.names.webshop, amount => Formatter.pluralText(amount, $t('onbekende webshop'), $t('onbekende webshops'))),
    });
}

function createResponsibilityPill(ids: string[], context: RecipientConditionContext) {
    return createPill({
        icon: 'star',
        name: $t('%H2'),
        operator: $t('%1q'),
        value: describeObjects(ids, context.names.responsibility, amount => Formatter.pluralText(amount, $t('onbekende functie'), $t('onbekende functies'))),
    });
}

/**
 * The rows the administrator selected in the table, or left out of “select all”.
 * A large selection is stored as several lists of ids.
 */
function createSelectionReader(count: (amount: number) => string): ConditionReader {
    const countIds = (key: string, value: unknown): number | null => {
        if (key === 'id') {
            // The list is empty when none of the selected rows match the search of the table
            if (!isFilterObject(value) || Object.keys(value).length !== 1 || !Array.isArray(value.$in) || !value.$in.every(id => typeof id === 'string')) {
                return null;
            }
            return value.$in.length;
        }
        if (key === '$or' && Array.isArray(value) && value.length > 0) {
            let total = 0;
            for (const part of value) {
                if (!isFilterObject(part) || Object.keys(part).length !== 1 || !('id' in part)) {
                    return null;
                }
                const amount = countIds('id', part.id);
                if (amount === null) {
                    return null;
                }
                total += amount;
            }
            return total;
        }
        return null;
    };

    return (key, value) => {
        const selected = countIds(key, value);
        if (selected !== null) {
            return [createPill({ icon: 'success', name: $t('Geselecteerd'), value: count(selected) })];
        }
        if (key === '$not' && isFilterObject(value) && Object.keys(value).length === 1) {
            const [excludedKey] = Object.keys(value);
            const excluded = countIds(excludedKey, value[excludedKey]);
            if (excluded !== null) {
                return [createPill({ icon: 'success', name: $t('Uitgezonderd'), value: count(excluded) })];
            }
        }
        return null;
    };
}

/**
 * The registration a members table requires: in its group, its period and its organization.
 * @param registration The conditions on one registration of the member.
 */
function readRequiredRegistration(registration: unknown, context: RecipientConditionContext): UIFilterPillData[] | null {
    if (!isFilterObject(registration)) {
        return null;
    }
    const pills: UIFilterPillData[] = [];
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

/**
 * The adults or minors option of the email composer, on the age of a member.
 */
function readAgeOption(age: unknown): UIFilterPillData[] | null {
    if (!isFilterObject(age) || Object.keys(age).length !== 1) {
        return null;
    }
    if (age.$gt === 17) {
        return [createPill({ icon: 'user', name: $t('Volwassenen') })];
    }
    if (age.$lt === 18) {
        return [createPill({ icon: 'user', name: $t('Minderjarigen') })];
    }
    return null;
}

const readMemberCondition: ConditionReader = (key, value, context) => {
    if (key === 'age') {
        return readAgeOption(value);
    }
    if (key === 'registrations' && isFilterObject(value) && Object.keys(value).length === 1 && '$elemMatch' in value) {
        return readRequiredRegistration(value.$elemMatch, context);
    }
    if (key === 'responsibilities' && isFilterObject(value) && Object.keys(value).length === 1 && isFilterObject(value.$elemMatch)) {
        return readOrganizationResponsibility(value.$elemMatch, context);
    }
    return null;
};

/**
 * The members with a responsibility in the organizations of the organizations table.
 */
function readOrganizationResponsibility(responsibility: FilterObject, context: RecipientConditionContext): UIFilterPillData[] | null {
    // Without an end date the filter also matches responsibilities that ended: the filters of the table read that one
    if (responsibility.endDate !== null || !('responsibilityId' in responsibility)) {
        return null;
    }
    const pills: UIFilterPillData[] = [];
    for (const [key, value] of Object.entries(responsibility)) {
        if (key === 'responsibilityId') {
            const ids = readIds(value);
            if (!ids) {
                return null;
            }
            pills.push(createResponsibilityPill(ids, context));
            continue;
        }
        if (key === 'endDate') {
            continue;
        }
        if (key === 'organization' && context.getOrganizationPills) {
            pills.push(...context.getOrganizationPills(value as StamhoofdFilter).map(pill => ({ ...pill, namePrefix: pill.namePrefix ?? (pill.name ? $t('%1PI') : undefined) })));
            continue;
        }
        return null;
    }
    return pills;
}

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
    if (key === 'member' && isFilterObject(value) && Object.keys(value).length === 1 && isFilterObject(value.$elemMatch) && Object.keys(value.$elemMatch).length === 1 && 'age' in value.$elemMatch) {
        return readAgeOption(value.$elemMatch.age);
    }
    // The members of a group of another organization need a registration with this organization
    if (key === 'member' && isFilterObject(value) && Object.keys(value).length === 1 && 'registrations' in value) {
        // The period is about the membership of the member, not about the registration itself
        return readMemberCondition('registrations', value.registrations, context)?.map(pill => ({ ...pill, namePrefix: $t('%1PM') })) ?? null;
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

const readDocumentCondition: ConditionReader = (key, value) => {
    // The documents table only shows the documents of one template, and the email is started from that table
    if (key === 'templateId' && typeof value === 'string') {
        return [];
    }
    return null;
};

function isReceivableBalanceType(value: unknown): value is ReceivableBalanceType {
    return typeof value === 'string' && Object.values(ReceivableBalanceType).includes(value as ReceivableBalanceType);
}

/**
 * The table and the composer each limit the type of the outstanding balances (members, accounts or organizations),
 * so the conditions are combined into one pill with the types that are left.
 */
function createReceivableBalanceTypeConditions(): Pick<RecipientTypeConditions, 'readers' | 'getCombinedPills'> {
    let types: ReceivableBalanceType[] | null = null;
    const limit = (isAllowed: (type: ReceivableBalanceType) => boolean): UIFilterPillData[] => {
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
        const { $eq, $in, $neq } = value;
        if (isReceivableBalanceType($eq)) {
            return limit(type => type === $eq);
        }
        if (Array.isArray($in) && $in.every(isReceivableBalanceType)) {
            return limit(type => $in.includes(type));
        }
        if (isReceivableBalanceType($neq)) {
            return limit(type => type !== $neq);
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

function isPaidByOrganization(key: string, value: unknown, matches: (value: unknown) => boolean): boolean {
    if (key === 'payingOrganizationId') {
        return matches(value);
    }
    if (key !== 'balanceItemPayments' || !isFilterObject(value) || !isFilterObject(value.$elemMatch)) {
        return false;
    }
    const balanceItem = value.$elemMatch.balanceItem;
    return Object.keys(value).length === 1 && Object.keys(value.$elemMatch).length === 1 && isFilterObject(balanceItem) && Object.keys(balanceItem).length === 1 && 'payingOrganizationId' in balanceItem && matches(balanceItem.payingOrganizationId);
}

/**
 * “Betalingen van verenigingen”: the type of recipient already says the payments are paid by an organization.
 */
const readOrganizationPaymentCondition: ConditionReader = (key, value) => {
    if (key !== '$or' || !Array.isArray(value) || value.length === 0) {
        return null;
    }
    const paidByOrganization = value.every((part) => {
        if (!isFilterObject(part) || Object.keys(part).length !== 1) {
            return false;
        }
        const [partKey] = Object.keys(part);
        return isPaidByOrganization(partKey, part[partKey], isNotNull);
    });
    return paidByOrganization ? [] : null;
};

/**
 * “Alle andere betalingen”: the payments that are not paid by an organization. The composer says it twice, about the
 * payment and about its items, which gets one pill.
 */
function createOtherPaymentReader(): ConditionReader {
    let hasPill = false;
    return (key, value) => {
        if (!isPaidByOrganization(key, value, isNull)) {
            return null;
        }
        if (hasPill) {
            return [];
        }
        hasPill = true;
        return [createPill({ icon: 'user', name: $t('Niet betaald door een vereniging') })];
    };
}

const readOrganizationCondition: ConditionReader = (key, value, context) => {
    if (key === 'tags') {
        const ids = readIds(value);
        if (!ids) {
            return null;
        }
        return [createPill({
            icon: 'company',
            name: $t('%3G'),
            operator: $t('%1q'),
            value: describeObjects(ids, context.names.tag, amount => Formatter.pluralText(amount, $t('onbekende tag'), $t('onbekende tags'))),
        })];
    }
    return null;
};

type RecipientTypeConditions = {
    /** How many rows are selected, such as “3 leden”. */
    count: (amount: number) => string;
    readers: ConditionReader[];
    /** Pills for conditions the readers combine, read after the whole filter. */
    getCombinedPills?: () => UIFilterPillData[];
};

function getTypeConditions(type: EmailRecipientFilterType): RecipientTypeConditions {
    switch (type) {
        case EmailRecipientFilterType.Members:
        case EmailRecipientFilterType.MemberParents:
        case EmailRecipientFilterType.MemberUnverified:
            return { count: amount => Formatter.pluralText(amount, $t('lid'), $t('leden')), readers: [readMemberCondition] };
        case EmailRecipientFilterType.RegistrationMembers:
        case EmailRecipientFilterType.RegistrationParents:
        case EmailRecipientFilterType.RegistrationUnverified:
            return { count: amount => Formatter.pluralText(amount, $t('inschrijving'), $t('inschrijvingen')), readers: [readRegistrationCondition] };
        case EmailRecipientFilterType.Orders:
            return { count: amount => Formatter.pluralText(amount, $t('bestelling'), $t('bestellingen')), readers: [readOrderCondition] };
        case EmailRecipientFilterType.ReceivableBalances:
            return { count: amount => Formatter.pluralText(amount, $t('openstaand bedrag'), $t('openstaande bedragen')), ...createReceivableBalanceTypeConditions() };
        case EmailRecipientFilterType.Documents:
            return { count: amount => Formatter.pluralText(amount, $t('document'), $t('documenten')), readers: [readDocumentCondition] };
        case EmailRecipientFilterType.Organizations:
            return { count: amount => Formatter.pluralText(amount, $t('%78'), $t('verenigingen')), readers: [readOrganizationCondition] };
        case EmailRecipientFilterType.WebshopDiscountCodes:
            return { count: amount => Formatter.pluralText(amount, $t('kortingscode'), $t('kortingscodes')), readers: [readDiscountCodeCondition] };
        case EmailRecipientFilterType.Payment:
            return { count: amount => Formatter.pluralText(amount, $t('betaling'), $t('betalingen')), readers: [createOtherPaymentReader()] };
        case EmailRecipientFilterType.PaymentOrganization:
            return { count: amount => Formatter.pluralText(amount, $t('betaling'), $t('betalingen')), readers: [readOrganizationPaymentCondition] };
    }
    // A type added by a newer version
    return { count: amount => amount.toString(), readers: [] };
}

function readCondition(key: string, value: unknown, readers: ConditionReader[], context: RecipientConditionContext): UIFilterPillData[] | null {
    for (const reader of readers) {
        const pills = reader(key, value, context);
        if (pills !== null) {
            return pills;
        }
    }
    return null;
}

function readFilter(filter: unknown, readers: ConditionReader[], context: RecipientConditionContext): ImplicitRecipientConditions {
    if (Array.isArray(filter)) {
        return readAll(filter, readers, context);
    }
    if (!isFilterObject(filter)) {
        return { pills: [], rest: filter as StamhoofdFilter };
    }

    // The keys of one object all have to match, like the filters of an $and
    const pills: UIFilterPillData[] = [];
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
    const pills: UIFilterPillData[] = [];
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
    const { count, readers, getCombinedPills } = getTypeConditions(type);
    const { pills, rest } = readFilter(filter, [createSelectionReader(count), ...readers], context);
    return { pills: [...pills, ...(getCombinedPills?.() ?? [])], rest };
}

/**
 * The contacts of each organization that get the email: the administrators or the members with a responsibility.
 * Null when the subfilter is not one the composer creates.
 */
export function readRecipientContactPills(subfilter: unknown, context: RecipientConditionContext): UIFilterPillData[] | null {
    if (!isFilterObject(subfilter) || Object.keys(subfilter).length !== 1) {
        return null;
    }

    // Contacts of an organization with a payment or an outstanding balance
    const responsibilityIds = 'responsibilityId' in subfilter
        ? readIds(subfilter.responsibilityId)
        : (isFilterObject(subfilter.meta) && Object.keys(subfilter.meta).length === 1 && 'responsibilityIds' in subfilter.meta ? readIds(subfilter.meta.responsibilityIds) : null);
    if (responsibilityIds) {
        return [createResponsibilityPill(responsibilityIds, context)];
    }

    // Administrators of the organizations of the organizations table
    const permissions = subfilter.permissions;
    if (!isFilterObject(permissions) || Object.keys(permissions).length !== 1) {
        return null;
    }
    if (permissions.level === PermissionLevel.Full) {
        return [createPill({ icon: 'user', name: $t('%ZZm') })];
    }
    if (Array.isArray(permissions.$or) && permissions.$or.length === 2) {
        const [full, finance] = permissions.$or;
        const isFull = isFilterObject(full) && Object.keys(full).length === 1 && full.level === PermissionLevel.Full;
        const isFinance = isFilterObject(finance) && Object.keys(finance).length === 1 && isFilterObject(finance.accessRights) && finance.accessRights.$elemMatch === AccessRight.OrganizationFinanceDirector;
        if (isFull && isFinance) {
            return [createPill({ icon: 'user', name: $t('%ZZs') })];
        }
    }
    return null;
}
