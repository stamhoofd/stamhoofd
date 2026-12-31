import { AutoEncoder, field, NumberDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import { compareCheckoutMethods, comparePaymentMethods } from '@stamhoofd/components/webshops/orderListMetadata';
import { CheckoutMethodType, mergeFilters, PaymentMethod } from '@stamhoofd/structures';
import type { InMemoryFilterCompiler, InMemoryFilterDefinitions } from '@stamhoofd/structures/filters/InMemoryFilter.js';
import { StringCompare } from '@stamhoofd/utility';
import type { SortDefinition, SortDefinitions } from '@stamhoofd/common-filters/Sorters';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilterTypes';
import type { SortItem } from '@stamhoofd/common-filters/SortList';
import { OrderStatus, type PrivateOrder } from '@stamhoofd/structures/webshops/Order.js';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, createInMemoryFilterCompiler } from '@stamhoofd/structures/filters/InMemoryFilter.js';
import { privateOrderWithTicketsFilterCompilers } from '@stamhoofd/structures/filters/inMemoryFilterDefinitions.js';
import type { IndexedDbIndexValue } from './IndexBox';
import { IndexBox } from './IndexBox';
import { isTicketFilterKey } from './orderTicketFilters';
import { Language } from '@stamhoofd/types/Language';

export enum OrderIndexedDBIndex {
    Number = 'number',
    CreatedAt = 'createdAt',
    Status = 'status',
    PaymentMethod = 'paymentMethod',
    CheckoutMethod = 'checkoutMethod',
    TimeSlotDate = 'timeSlotDate',
    ValidAt = 'validAt',
    Name = 'name',
    Email = 'email',
    Phone = 'phone',
    TotalPrice = 'totalPrice',
    Amount = 'amount',
    OpenBalance = 'openBalance',
    Location = 'location',
    TimeSlotTime = 'timeSlotTime',
}

/**
 * Don't forget to add the required in memory filters.
 */
export const ordersIndexedDBSorters: SortDefinitions<PrivateOrder> = new Map<string, SortDefinition<PrivateOrder>>([
    ['id', {
        getValue: value => value.id,
    }],
    [OrderIndexedDBIndex.CreatedAt, {
        getValue: value => value.createdAt.getTime(),
    }],
    [OrderIndexedDBIndex.Number, {
        getValue: value => value.number,
    }],
    [OrderIndexedDBIndex.Status, {
        getValue: value => value.status,
    }],
    [OrderIndexedDBIndex.PaymentMethod, {
        getValue: value => value.data.paymentMethod,
    }],
    [OrderIndexedDBIndex.CheckoutMethod, {
        getValue: value => value.data.checkoutMethod?.type,
    }],
    [OrderIndexedDBIndex.TimeSlotDate, {
        getValue: value => value.data.timeSlot?.date.getTime(),
    }],
    [OrderIndexedDBIndex.ValidAt, {
        getValue: value => value.validAt?.getTime(),
    }],
    [OrderIndexedDBIndex.Name, {
        getValue: value => value.data.customer.name,
    }],
    [OrderIndexedDBIndex.Email, {
        getValue: value => value.data.customer.email,
    }],
    [OrderIndexedDBIndex.Phone, {
        getValue: value => value.data.customer.phone,
    }],

    // Generated (these are stored in the indexes)
    [OrderIndexedDBIndex.TotalPrice, {
        getValue: value => value.data.totalPrice,
    }],
    [OrderIndexedDBIndex.Amount, {
        getValue: value => value.data.amount,
    }],
    [OrderIndexedDBIndex.OpenBalance, {
        getValue: value => value.openBalance,
    }],
    [OrderIndexedDBIndex.Location, {
        // Always the same language: the stored values don't change together with the language of the dashboard
        getValue: value => value.data.getLocationName(Language.Dutch) ?? 'Onbekend',
    }],
    [OrderIndexedDBIndex.TimeSlotTime, {
        getValue: value => value.data.timeSlot?.timeIndex,
    }],
]);

export type OrderIndexKey = OrderIndexedDBIndex | 'id';

// The stored status strings also serve filters and legacy cursors. Rank them only for grouped queries.
const statusRank = new Map(Object.values(OrderStatus).map((status, index) => [status.toLocaleLowerCase(), index]));

export type OrderSortItem = SortItem & { key: OrderIndexKey };

export function getMethodRanks(key: OrderIndexKey) {
    let methods: string[];
    if (key === OrderIndexedDBIndex.CheckoutMethod) {
        methods = Object.values(CheckoutMethodType).sort(compareCheckoutMethods);
    } else if (key === OrderIndexedDBIndex.PaymentMethod) {
        methods = Object.values(PaymentMethod).sort(comparePaymentMethods);
    } else {
        return null;
    }
    // Missing methods are stored as the empty string and sort first in ascending order.
    return new Map(['', ...methods].map((method, rank) => [method.toLocaleLowerCase(), rank]));
}

export function groupedOrderKey(key: OrderIndexKey, value: IDBValidKey | undefined, methodRanks = getMethodRanks(key)): IDBValidKey {
    // Older records may omit the index key for the same group now stored as ''.
    if (value === undefined && nullableGroupIndexes.has(key)) {
        value = '';
    }
    if (methodRanks && typeof value === 'string') {
        return methodRanks.get(value) ?? value;
    }
    if (key === OrderIndexedDBIndex.Status && typeof value === 'string') {
        return statusRank.get(value) ?? value;
    }
    // A missing value (e.g. no order number) must not remove the order from its group.
    return value ?? [];
}

/**
 * The keys whose stored index value is the lowercased value a filter on that key reads from a decoded order.
 * Every in-memory comparison lowercases both of its sides, so filtering these keys on the stored index values
 * matches the same orders as filtering them on decoded orders. A missing index value means the order has null there.
 *
 * Other indexes are left out: when an order has no value (e.g. no time slot), PrivateOrderEncodeableIndexes
 * stores its default (0 or '') instead of leaving the order out of the index.
 */
const filterableIndexKeys: OrderIndexKey[] = [
    'id',
    OrderIndexedDBIndex.Number,
    OrderIndexedDBIndex.CreatedAt,
    OrderIndexedDBIndex.Status,
    OrderIndexedDBIndex.PaymentMethod,
    OrderIndexedDBIndex.Name,
    OrderIndexedDBIndex.Email,
    OrderIndexedDBIndex.Phone,
    OrderIndexedDBIndex.TotalPrice,
    OrderIndexedDBIndex.Amount,
];

const defaultIdFilter = createInMemoryFilterCompiler('id');
const normalizeId = (id: string) => StringCompare.normalizeForEquality(id.toLocaleLowerCase());

function isOrderIdList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(id => typeof id === 'string');
}

// A Shift selection can contain thousands of IDs. Normalize them once for both indexed and decoded orders.
export const compileOrderIdFilter: InMemoryFilterCompiler = (filter, parent, key) => {
    if (filter && typeof filter === 'object' && '$in' in filter && Object.keys(filter).length === 1 && isOrderIdList(filter.$in)) {
        const ids = new Set(filter.$in.map(normalizeId));
        return (order: { id: string }) => ids.has(normalizeId(order.id));
    }
    return defaultIdFilter(filter, parent, key);
};

// For these two group keys only, '' in IndexBox.indexes unambiguously means null on the order.
export const nullableGroupIndexes: ReadonlySet<string> = new Set([OrderIndexedDBIndex.CheckoutMethod, OrderIndexedDBIndex.TimeSlotTime]);
export const nullableDateIndexes: ReadonlySet<string> = new Set([OrderIndexedDBIndex.ValidAt, OrderIndexedDBIndex.TimeSlotDate]);

const compileAmountToPay: InMemoryFilterCompiler = (filter) => {
    const matches = compileToInMemoryFilter(filter, baseInMemoryFilterCompilers);
    return (order: { status: string; openBalance: number; totalPrice: number }) => {
        // Canceled and deleted orders have a zero totalToPay, but amountToPay still uses the original price.
        const canceled = order.status === OrderStatus.Canceled.toLowerCase() || order.status === OrderStatus.Deleted.toLowerCase();
        return matches(canceled ? order.openBalance + order.totalPrice : order.openBalance);
    };
};

// WebshopTimeSlot.timeIndex concatenates the two HHMM values, including hours after midnight.
function compileSlotMinutes(offset: number): InMemoryFilterCompiler {
    return (filter) => {
        const matches = compileToInMemoryFilter(filter, baseInMemoryFilterCompilers);
        return (order: { timeSlotTime?: string | null }) => {
            const time = order.timeSlotTime;
            const minutes = time ? Number(time.slice(offset, offset + 2)) * 60 + Number(time.slice(offset + 2, offset + 4)) : null;
            return matches(minutes);
        };
    };
}

// These nested fields have a separate, compact index, stored by order ID.
const detailKeys = new Set(['checkoutMethodId', 'items', 'payments', 'discountCodes', 'recordAnswers']);

/**
 * Compilers for filtering on the index values stored alongside each order (IndexBox.indexes), plus its id.
 */
export const orderIndexesInMemoryFilterCompilers: InMemoryFilterDefinitions = new Map([
    ...baseInMemoryFilterCompilers,
    ...[...privateOrderWithTicketsFilterCompilers].filter(([key]) => detailKeys.has(key) || isTicketFilterKey(key)),
    ['amountToPay', compileAmountToPay],
    ['openBalance', createInMemoryFilterCompiler('openBalance')],
    ['timeSlotStartTime', compileSlotMinutes(0)],
    ['timeSlotEndTime', compileSlotMinutes(4)],
    ...[...filterableIndexKeys, ...nullableGroupIndexes, ...nullableDateIndexes].map(key => [key, key === 'id' ? compileOrderIdFilter : createInMemoryFilterCompiler(key)] as const),
]);

const logicalOperators = ['$and', '$or', '$not'];

/**
 * The filter split in parts that all have to match ($and), e.g. { a: 1, $and: [{ b: 2 }, { c: 3 }] } gives { a: 1 }, { b: 2 } and { c: 3 }.
 */
export function getFilterConjuncts(filter: StamhoofdFilter | null): StamhoofdFilter[] {
    if (filter === null) {
        return [];
    }
    if (Array.isArray(filter)) {
        return filter.flatMap(getFilterConjuncts);
    }
    if (typeof filter !== 'object') {
        return [filter];
    }

    const entries = Object.entries(filter);
    if (entries.length === 1 && entries[0][0] === '$and') {
        return getFilterConjuncts(entries[0][1] as StamhoofdFilter);
    }
    if (entries.length > 1) {
        return entries.flatMap(([key, value]) => getFilterConjuncts({ [key]: value } as StamhoofdFilter));
    }
    return [filter];
}

/** Only independent ID constraints can narrow the candidates before evaluating the rest of the filter. */
export function getOrderIdFilter(filter: StamhoofdFilter | null) {
    return mergeFilters(getFilterConjuncts(filter).filter((part) => {
        const keys = getIndexKeysOfFilter(part);
        return keys?.size === 1 && keys.has('id');
    }));
}

function isGroupEquality(condition: unknown): condition is { $eq: string | null } {
    return condition !== null && typeof condition === 'object'
        && Object.keys(condition).length === 1 && '$eq' in condition
        && (condition.$eq === null || typeof condition.$eq === 'string');
}

/**
 * The keys the filter reads, or null if it reads a key that cannot be filtered on the stored index values.
 */
export function getIndexKeysOfFilter(filter: StamhoofdFilter | null, allowGroupFilters = false, allowTickets = false) {
    const keys = new Set<OrderIndexKey | 'details' | 'tickets'>();

    const collect = (f: StamhoofdFilter | null, allowGroups: boolean): boolean => {
        if (Array.isArray(f)) {
            return f.every(item => collect(item, allowGroups));
        }
        if (f === null || typeof f !== 'object') {
            return false;
        }
        return Object.entries(f).every(([key, value]) => {
            if (logicalOperators.includes(key)) {
                return collect(value as StamhoofdFilter, allowGroups && key !== '$or');
            }
            if (allowTickets && isTicketFilterKey(key)) {
                keys.add('tickets');
                return true;
            }
            if (allowGroupFilters && detailKeys.has(key)) {
                keys.add('details');
                return true;
            }
            if (allowGroupFilters && key === 'amountToPay') {
                keys.add(OrderIndexedDBIndex.Status);
                keys.add(OrderIndexedDBIndex.OpenBalance);
                keys.add(OrderIndexedDBIndex.TotalPrice);
                return true;
            }
            if (allowGroupFilters && key === 'openBalance') {
                keys.add(OrderIndexedDBIndex.OpenBalance);
                return true;
            }
            if (allowGroupFilters && (key === 'timeSlotStartTime' || key === 'timeSlotEndTime')) {
                keys.add(OrderIndexedDBIndex.TimeSlotTime);
                return true;
            }
            const group = allowGroups && nullableGroupIndexes.has(key) && isGroupEquality(value);
            const date = allowGroupFilters && nullableDateIndexes.has(key);
            if (!group && !date && !(filterableIndexKeys as string[]).includes(key)) {
                return false;
            }
            keys.add(key as OrderIndexKey);
            return true;
        });
    };

    return collect(filter, allowGroupFilters) && keys.size > 0 ? keys : null;
}

/**
 * Splits off the parts of the filter that can be evaluated on the stored index values.
 *
 * @param alwaysMatching parts that every stored order matches, which can be left out of both
 * @returns indexFilter: an $and of those parts, which every order that matches the filter also matches
 * @returns coversFilter: true if the indexFilter matches exactly the same orders as the filter
 * @returns ticketFilter: when present, evaluate this expression on tickets and indexed values after applying the indexFilter
 */
export function splitIndexFilter(filter: StamhoofdFilter | null, alwaysMatching: StamhoofdFilter | null, allowGroupFilters = false): { indexFilter: StamhoofdFilter | null; coversFilter: boolean; ticketFilter?: StamhoofdFilter } {
    const ignored = new Set(getFilterConjuncts(alwaysMatching).map(c => JSON.stringify(c)));
    const indexConjuncts: StamhoofdFilter[] = [];
    const remaining: StamhoofdFilter[] = [];

    for (const conjunct of getFilterConjuncts(filter)) {
        if (ignored.has(JSON.stringify(conjunct))) {
            continue;
        }
        if (getIndexKeysOfFilter(conjunct, allowGroupFilters)) {
            indexConjuncts.push(conjunct);
        } else {
            remaining.push(conjunct);
        }
    }

    const indexFilter = indexConjuncts.length === 0 ? null : (indexConjuncts.length === 1 ? indexConjuncts[0] : { $and: indexConjuncts });
    // Leave mixed alternatives intact. Splitting them into conjuncts would discard valid matches.
    if (allowGroupFilters && remaining.length && remaining.every(part => getIndexKeysOfFilter(part, true, true)?.has('tickets'))) {
        return { indexFilter, coversFilter: false, ticketFilter: { $and: remaining } };
    }
    return { indexFilter, coversFilter: remaining.length === 0 };
}

export type OrderIndexLookup = { index: OrderIndexedDBIndex; key: number | string };

/** Match the equality or its complement generated by a group heading. */
export function getGroupIndexLookup(filter: StamhoofdFilter) {
    const exclude = filter !== null && typeof filter === 'object' && '$not' in filter;
    const group = exclude ? filter.$not : filter;
    if (!group || typeof group !== 'object' || Object.keys(group).length !== 1) {
        return null;
    }
    const [index, condition] = Object.entries(group)[0] as [OrderIndexedDBIndex, unknown];
    if (!isGroupEquality(condition)) {
        return null;
    }
    const nullable = nullableGroupIndexes.has(index);
    if (!nullable && index !== OrderIndexedDBIndex.Status && index !== OrderIndexedDBIndex.PaymentMethod) {
        return null;
    }
    if (nullable ? condition.$eq === '' : condition.$eq === null) {
        return null;
    }
    return { index, key: condition.$eq?.toLocaleLowerCase() ?? '', exclude };
}

/**
 * An e-mail address is left out: equality ignores accents, a lookup of the index key does not.
 */
const exactLookupIndexes: OrderIndexedDBIndex[] = [OrderIndexedDBIndex.Number, OrderIndexedDBIndex.Phone];
// These values can match many orders. Seek only within an existing set of candidate IDs.
const intersectionIndexes = [...exactLookupIndexes, OrderIndexedDBIndex.TotalPrice, OrderIndexedDBIndex.Amount, OrderIndexedDBIndex.CreatedAt];

/**
 * Returns the index key to look up if the filter only matches orders with one exact value for an index,
 * e.g. { number: { $eq: 12 } }, so the index can return just those orders.
 */
export function getExactIndexLookup(filter: StamhoofdFilter | null, intersect = false): OrderIndexLookup | null {
    if (filter === null || typeof filter !== 'object' || Array.isArray(filter)) {
        return null;
    }

    const entries = Object.entries(filter);
    const indexes = intersect ? intersectionIndexes : exactLookupIndexes;
    if (entries.length !== 1 || !(indexes as string[]).includes(entries[0][0])) {
        return null;
    }
    const [index, condition] = entries[0] as [OrderIndexedDBIndex, unknown];

    if (condition === null || typeof condition !== 'object') {
        return null;
    }

    const conditionEntries = Object.entries(condition as Record<string, unknown>);
    if (conditionEntries.length !== 1 || conditionEntries[0][0] !== '$eq') {
        return null;
    }

    const value = conditionEntries[0][1];
    if (typeof value === 'number') {
        return { index, key: value };
    }
    if (typeof value === 'string') {
        // Same lowercasing as the stored index values
        return { index, key: value.toLocaleLowerCase() };
    }
    return null;
}

/**
 * Whether IndexedDB stores the value as a key in an index. Orders without one are left out of that index.
 */
export function isIndexableValue(value: unknown): value is IDBValidKey {
    return value !== null && value !== undefined && !(typeof value === 'number' && Number.isNaN(value));
}

/**
 * The key of the order in the index of a sort key, or null if the order is not in that index.
 */
export function getOrderIndexKey(order: PrivateOrder, key: OrderIndexKey): IDBValidKey | null {
    const value: unknown = key === 'id' ? order.id : getPrivateOrderIndexes(order)[key];
    return isIndexableValue(value) ? value : null;
}

/**
 * Compares index keys like indexedDB.cmp, but much faster for the numbers and strings that the indexes contain.
 */
export function compareIndexKeys(a: IDBValidKey, b: IDBValidKey): number {
    const typeA = typeof a;
    if (typeA === typeof b && (typeA === 'string' || typeA === 'number')) {
        return a < b ? -1 : (a > b ? 1 : 0);
    }
    return indexedDB.cmp(a, b);
}

/**
 * Wraps a PrivateOrder in an IndexBox - which will save extra indexes in encoded form only.
 * IndexedDB uses these generated indexes for efficient sorting.
 */
export function createPrivateOrderIndexBox(data: PrivateOrder) {
    return new IndexBox({ data, getIndexes: getPrivateOrderIndexes });
};

export class PrivateOrderEncodeableIndexes extends AutoEncoder implements Record<OrderIndexedDBIndex, IndexedDbIndexValue> {
    @field({ decoder: NumberDecoder })
    createdAt: number = 0;

    @field({ decoder: NumberDecoder })
    number: number = 0;

    @field({ decoder: StringDecoder })
    status: string = '';

    @field({ decoder: StringDecoder })
    paymentMethod: string = '';

    @field({ decoder: StringDecoder })
    checkoutMethod: string = '';

    @field({ decoder: NumberDecoder })
    timeSlotDate: number = 0;

    @field({ decoder: NumberDecoder })
    validAt: number = 0;

    @field({ decoder: StringDecoder })
    name: string = '';

    @field({ decoder: StringDecoder })
    email: string = '';

    @field({ decoder: StringDecoder })
    phone: string = '';

    @field({ decoder: NumberDecoder })
    totalPrice: number = 0;

    @field({ decoder: NumberDecoder })
    amount: number = 0;

    @field({ decoder: NumberDecoder })
    openBalance: number = 0;

    @field({ decoder: StringDecoder })
    location: string = '';

    @field({ decoder: StringDecoder })
    timeSlotTime: string = '';
}

export function getPrivateOrderIndexes(order: PrivateOrder): PrivateOrderEncodeableIndexes {
    return PrivateOrderEncodeableIndexes.create(
        Object.fromEntries(
            Object.values(OrderIndexedDBIndex).map((generatedIndex) => {
                const getIndex = ordersIndexedDBSorters.get(generatedIndex)!.getValue;
                let index = getIndex(order);

                if (typeof index === 'string') {
                    index = index.toLocaleLowerCase();
                }

                return [generatedIndex, index];
            }),
        ),
    );
};
