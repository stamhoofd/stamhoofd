import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import type { ObjectFetcher } from '@stamhoofd/components/tables/classes/ObjectFetcher.ts';
import type { CountFilteredRequest, PrivateOrderWithTickets, SortItem, SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { assertSort, getOrderSearchFilter, getSortFilter, LimitedFilteredRequest, mergeFilters, SortItemDirection } from '@stamhoofd/structures';
import { parsePhoneNumber } from 'libphonenumber-js/max';
import { toRaw } from 'vue';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { filterNeedsTickets } from '../orderTicketFilters';
import type { OrderSortItem } from '../ordersIndexedDBSorters';
import { getFilterConjuncts, getIndexKeysOfFilter, getOrderIndexKey, OrderIndexedDBIndex, ordersIndexedDBSorters, splitIndexFilter } from '../ordersIndexedDBSorters';
import type { WebshopManager } from '../WebshopManager';
import { WebshopSettingsKeys } from '../repositories/WebshopSettingsStore';
import { OrderRequiredFilterHelper } from './OrderRequiredFilterHelper';

/**
 * Where to continue for a next request that fetch returned: by its identity, so tables and exports that fetch at the same
 * time each continue their own pages.
 */
const resumeStates = new WeakMap<LimitedFilteredRequest, {
    /**
     * The sort index key of the last order of the previous page: the next page continues after it, also when other tabs
     * changed the stored orders in between.
     */
    indexKeyToResumeAfter: IDBValidKey | null;
    bulk?: { ids: string[]; idOffset: number };
}>();

type ObjectType = PrivateOrderWithTickets;

function groupedSort(list: SortList): OrderSortItem[] {
    const [group, row, id] = list;
    if (!groupKeys.has(group.key) || row.key === 'id' || !ordersIndexedDBSorters.has(row.key) || id.key !== 'id') {
        throw new Error('Invalid grouped order sort');
    }
    return list as OrderSortItem[];
}

const groupKeys = new Set<string>([
    OrderIndexedDBIndex.Status,
    OrderIndexedDBIndex.CheckoutMethod,
    OrderIndexedDBIndex.TimeSlotTime,
    OrderIndexedDBIndex.PaymentMethod,
]);

function extendSort(list: SortList, grouped: boolean): SortList {
    if (grouped && list.length === 2 && list[1].key !== 'id') {
        // Keep both fields even when equal: a single field still uses the legacy cursor.
        const row = list[0].key === list[1].key ? list[0] : list[1];
        return [...list, { key: 'id', order: row.order }];
    }

    /**
     * IndexedDB does first sort on the index of the cursor and next on the id.
     * Because of this we always have to sort on id, with the same direction/order as the first sort item.
     */
    const order = list[0]?.order ?? SortItemDirection.ASC;
    return assertSort(list, [{ key: 'id', order }]);
}

/**
 * The keys this builds (number, email, phone, name) can all be filtered on the stored index values.
 */
function searchToFilter(search: string | null): StamhoofdFilter | null {
    return getOrderSearchFilter(search, parsePhoneNumber);
}

/**
 * The key of the order in the sort index, as OrdersStore.sortIds expects it.
 */
function getSortIndexKey(order: PrivateOrderWithTickets, sortItem: SortItem & { key: OrderIndexedDBIndex | 'id' }): IDBValidKey | null {
    const value = getOrderIndexKey(order, sortItem.key);
    if (value === null || sortItem.key === 'id') {
        return value;
    }
    return [value, order.id];
}

export function useOrdersObjectFetcher(manager: WebshopManager, overrides?: Partial<ObjectFetcher<ObjectType>>, featureEnabled = useFeatureFlag()): ObjectFetcher<ObjectType> & { reset: () => void; isWaitingForInternet: boolean } {
    // A verified change can bring an order into a status filter. Only the ID selection is stable.
    async function refreshBeforeFiltering(indexFilter: StamhoofdFilter, signal?: AbortSignal) {
        const selection = mergeFilters(getFilterConjuncts(indexFilter).filter((part) => {
            const keys = getIndexKeysOfFilter(part);
            return keys?.size === 1 && keys.has('id');
        }));
        await manager.orders.refreshBeforeFiltering(selection, signal);
    }

    const objectFetcher = {
        isOffline: false,
        internetPromise: null as Promise<void> | null,
        lastInternetLoad: 0,
        lastInternetAttempt: 0,
        /**
         * True while a fetch waits for the sync before reading, so it will read whatever the sync stores.
         */
        isWaitingForInternet: false,
        extendSort(list: SortList) {
            return extendSort(list, featureEnabled('table-list-view'));
        },
        get preserveExplicitSelection() {
            return featureEnabled('table-list-view') ? 'local' as const : undefined;
        },
        getBulkSort(list: SortList) {
            return list.length === 3 && featureEnabled('table-list-view') ? groupedSort(list) : undefined;
        },
        getSortValue(order: ObjectType, key: string) {
            return ordersIndexedDBSorters.get(key)?.getValue(order);
        },
        /**
         * Only the first read waits for the network: until then the stored orders can be missing or outdated.
         * Later reads use the stored orders right away, and the sync updates the table when it brings in changes.
         */
        async syncBeforeReading() {
            if (this.lastInternetLoad === 0 && !this.isOffline) {
                this.isWaitingForInternet = true;
                try {
                    await this.loadFromInternet();
                } finally {
                    this.isWaitingForInternet = false;
                }
                return;
            }

            this.loadFromInternet().catch(reportCaughtException('browser.dashboard.use_orders_object_fetcher'));
        },
        async loadFromInternet() {
            if (this.internetPromise) {
                return this.internetPromise;
            }

            this.internetPromise = this.doLoadFromInternet().finally(() => {
                this.internetPromise = null;
            });

            return this.internetPromise;
        },
        async doLoadFromInternet() {
            // Prevent doing multiple calls within 5 seconds (other rate limiting should happen outside of the object fetcher).
            // Until a sync succeeded, the stored orders can be missing, so a retry always fetches.
            if (this.lastInternetLoad !== 0 && this.lastInternetAttempt > Date.now() - 5_000) {
                return;
            }
            this.lastInternetAttempt = Date.now();

            try {
                this.isOffline = false;

                await manager.syncAll();
                this.lastInternetLoad = Date.now();
            } catch (e) {
                if (Request.isNetworkError(e)) {
                    console.warn('Failed to fetch new orders from the network', e);
                    this.isOffline = true;
                } else {
                    throw e;
                }
            }
        },

        async fetch(data: LimitedFilteredRequest, options?: { signal?: AbortSignal; bulk?: boolean }) {
            data = toRaw(data);
            console.log('Orders(IndexedDb).fetch', data);
            const results: PrivateOrderWithTickets[] = [];
            const filters = [data.filter];

            const searchFilter = searchToFilter(data.search);
            if (searchFilter !== null) {
                filters.push(searchFilter);
            }

            // A next page continues after the order in resumeStates: its pageFilter is not needed to read it
            if (!data.pageFilter) {
                await this.syncBeforeReading();
            }

            // validate sort
            if (data.sort.length === 0) {
                throw new Error('No sort items set');
            }

            const listEnabled = featureEnabled('table-list-view');
            const grouped = data.sort.length === 3 && listEnabled ? groupedSort(data.sort) : null;
            if (!grouped && data.sort.length > 2) {
                throw new Error('Too many sort items set');
            }

            if (!data.sort.some(item => item.key === 'id')) {
                throw new Error('No valid sort set, or id is not in the sort list');
            }

            const sortItem = data.sort[0] as (SortItem & { key: OrderIndexedDBIndex | 'id' });

            if (sortItem.key === 'id' && data.sort.length > 1) {
                // We don't support this
                throw new Error('Sorting first by id and other keys is not supported');
            }

            // create filter
            const filter = mergeFilters(filters, '$and');

            console.log('Orders(IndexedDb).fetch', 'streamOrders, filter', filter, 'sortItem', sortItem, 'limit', data.limit);

            const resume = resumeStates.get(data);
            const indexKeyToResumeAfter = resume?.indexKeyToResumeAfter ?? null;

            const { indexFilter, coversFilter } = splitIndexFilter(filter, OrderRequiredFilterHelper.getDefault(manager.preview.id));
            const pageOptions = {
                callback: (order: PrivateOrderWithTickets) => {
                    results.push(order);
                },
                limit: data.limit,
                signal: options?.signal,
            };

            let groupedCursor: IDBValidKey[] | null = null;
            // A selection made in a group can still be active on the first page in columns.
            const versionedColumns = listEnabled && !grouped && !options?.bulk && !data.pageFilter;
            let isCurrent: (() => Promise<boolean>) | undefined;
            const checkTickets = !options?.bulk && (grouped || versionedColumns) && filterNeedsTickets(filter);
            const ticketVersion = checkTickets ? await manager.settings.get<string>(WebshopSettingsKeys.TicketsChangeToken) : undefined;
            let bulk = resume?.bulk;
            if (indexFilter && listEnabled && !bulk) {
                await refreshBeforeFiltering(indexFilter, options?.signal);
            }
            if (grouped && options?.bulk) {
                // A sync can move orders across the cursor in either direction. Freeze membership and order once per action.
                if (!bulk) {
                    const candidates = indexFilter ? await manager.orders.getCandidateIds(indexFilter) : null;
                    let ids = candidates?.ids ?? null;
                    if (!coversFilter || candidates?.exact === false) {
                        const matches = new Set<string>();
                        await manager.streamOrdersWithPatchedTickets({
                            callback: (order) => {
                                matches.add(order.id);
                            },
                            filter,
                            ids: ids ? [...ids] : undefined,
                            withTickets: false,
                            signal: options.signal,
                        });
                        ids = matches;
                    } else if (!indexFilter) {
                        await manager.orders.refreshInvalidatedCandidates(null, options.signal);
                    }
                    const page = await manager.orders.sortGroupedIds(ids, grouped, null);
                    bulk = { ids: page.ids, idOffset: 0 };
                }
                const visited = await manager.streamOrdersWithPatchedTickets({ ...pageOptions, ...bulk });
                bulk = { ids: bulk.ids, idOffset: bulk.idOffset + visited };
            } else if (indexFilter || grouped) {
                // Find and sort the matching orders on their stored index values, so only the orders of this page get decoded
                const candidates = indexFilter ? await manager.orders.getCandidateIds(indexFilter) : null;
                const ids = candidates?.ids ?? null;
                const page = grouped
                    ? await manager.orders.sortGroupedIds(ids, grouped, indexKeyToResumeAfter as IDBValidKey[] | null)
                    : null;
                if (page || versionedColumns) {
                    // Sorting can see a newer version than the filter, even when it found no candidates.
                    isCurrent = candidates?.isCurrent ?? page?.isCurrent;
                }
                const sortedIds = page?.ids ?? await manager.orders.sortIds(ids!, sortItem, indexKeyToResumeAfter);

                await manager.streamOrdersWithPatchedTickets({
                    ...pageOptions,
                    filter,
                    ids: sortedIds,
                    idOffset: page?.idOffset,
                });
                if (page && results.length >= data.limit && results.length > 0) {
                    // Resume with the exact stored keys, even when the decoded order has different defaults.
                    groupedCursor = page.cursorFor(results[results.length - 1].id);
                }
            } else {
                if (versionedColumns) {
                    const token = await manager.settings.get<string>(WebshopSettingsKeys.OrdersChangeToken);
                    isCurrent = async () => token === await manager.settings.get<string>(WebshopSettingsKeys.OrdersChangeToken);
                }
                await manager.streamOrdersWithPatchedTickets({
                    ...pageOptions,
                    filter,
                    sortItem,
                    after: indexKeyToResumeAfter,
                });
            }

            // create next request
            const lastItem = results[results.length - 1];
            let next: LimitedFilteredRequest | undefined = undefined;

            if (lastItem && results.length >= data.limit && (!bulk || bulk.idOffset < bulk.ids.length)) {
                const pageFilter = getSortFilter(lastItem, ordersIndexedDBSorters, data.sort);

                next = new LimitedFilteredRequest({
                    filter: data.filter,
                    sort: data.sort,
                    limit: data.limit,
                    search: data.search,
                    pageFilter,
                });

                if (!pageFilter || JSON.stringify(pageFilter) === JSON.stringify(data.pageFilter)) {
                    console.error('Found infinite loading loop for', data);
                    next = undefined;
                }
            }

            console.log('[Done] Orders(IndexedDb).fetch', { results, next });

            if (!data.pageFilter && results.length === 0 && this.isOffline) {
                // First page load failed
                throw new SimpleError({
                    code: 'network_error',
                    message: 'No internet connection',
                });
            }

            if (next) {
                resumeStates.set(next, {
                    indexKeyToResumeAfter: bulk ? null : groupedCursor ?? getSortIndexKey(lastItem, sortItem),
                    bulk,
                });
            }

            if (checkTickets && isCurrent) {
                const ordersCurrent = isCurrent;
                isCurrent = async () => await ordersCurrent() && ticketVersion === await manager.settings.get<string>(WebshopSettingsKeys.TicketsChangeToken);
            }
            return { results, next, isCurrent };
        },
        async fetchCount(data: CountFilteredRequest, options?: { signal?: AbortSignal }): Promise<number> {
            data = toRaw(data);
            console.log('Orders(IndexedDb).fetchCount', data);

            await this.syncBeforeReading();

            if (!data.search && OrderRequiredFilterHelper.isDefault(manager.preview.id, data.filter)) {
                return await manager.orders.countAll();
            }

            let count = 0;

            const filters = [data.filter];

            const searchFilter = searchToFilter(data.search);
            if (searchFilter !== null) {
                filters.push(searchFilter);
            }

            const filter = mergeFilters(filters, '$and');
            const { indexFilter, coversFilter } = splitIndexFilter(filter, OrderRequiredFilterHelper.getDefault(manager.preview.id));
            if (indexFilter && featureEnabled('table-list-view')) {
                await refreshBeforeFiltering(indexFilter, options?.signal);
            }
            const candidates = indexFilter ? await manager.orders.getCandidateIds(indexFilter) : null;

            if (candidates && candidates.exact && coversFilter) {
                return candidates.ids.size;
            }

            await manager.streamOrdersWithPatchedTickets({
                callback: () => {
                    count++;
                },
                filter,
                ids: candidates ? [...candidates.ids] : undefined,
                // Counting never looks at an order, let alone at its tickets
                withTickets: false,
                signal: options?.signal,
            });
            console.log('[Done] Orders(IndexedDb).fetchCount', data, count);

            return count;
        },
        reset() {
            this.isOffline = false;
            this.lastInternetLoad = 0;
            this.lastInternetAttempt = 0;
            this.internetPromise = null;
        },
        ...overrides,
    };

    return objectFetcher;
}
