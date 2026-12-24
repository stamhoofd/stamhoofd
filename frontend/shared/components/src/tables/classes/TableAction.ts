import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { deepSet } from '@stamhoofd/common-encoding';

import type { StamhoofdFilter } from '@stamhoofd/structures';
import { CountFilteredRequest, LimitedFilteredRequest, mergeFilters } from '@stamhoofd/structures';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import type { FetchAllOptions, FetchLimitSettings, ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import { fetchAll } from '#tables/classes/ObjectFetcher.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

type ObjectWithId = { id: string };

export interface TableActionSelection<T extends ObjectWithId> {
    /**
     * If you want to manually use the filter, or query data
     */
    filter: LimitedFilteredRequest;
    /** Original filter before restricting the request to selected IDs, for batched checks. */
    filterWithoutSelection?: LimitedFilteredRequest['filter'];
    fetcher: ObjectFetcher<T>;

    cachedAllValues?: T[];
    explicitGroupSelection?: boolean;
    getLoadedRows?: () => T[];
    getFilteredCount?: () => number | null;
    hasLoadedAllRows?: () => boolean;
    isRowCollapsed?(row: T): boolean;
    isPageCurrent?: () => Promise<boolean>;
    invalidateQuery?: (membershipChanged: boolean) => void;
    /** A retry on a stale menu must not pick up a different set of rows. */
    stale?: boolean;
    /** What 'select all' contained when the menu opened, including rows in collapsed groups. Without a count only the loaded rows are known. The table can load other rows while the menu stays open. */
    shownInverseSelection?: { loadedIds: string[]; count: number | null };

    // Manually selected rows that are already in memory
    markedRows: Map<string, T>;

    /**
     * When true: only the marked rows are selected.
     * When false: all rows are selected, except the marked rows
     */
    markedRowsAreSelected: boolean | null;

    /** Ticked rows that the action leaves out, because they don't match the filter or search. */
    leftOutIds?: string[];
    /** Ticked rows that are not loaded in the table. Only the fetcher knows whether they match the filter and search. */
    uncheckedIds?: string[];
}

/** The SQL filter compiler accepts at most 1,000 values per $in. */
export function getSelectionIdFilter(ids: string[]): StamhoofdFilter {
    const limit = 1000;
    if (ids.length <= limit) {
        return { id: { $in: ids } };
    }
    return { $or: getBatches(ids, limit).map(batch => ({ id: { $in: batch } })) };
}

function getBatches(ids: string[], size: number) {
    return Array.from({ length: Math.ceil(ids.length / size) }, (_, index) => ids.slice(index * size, (index + 1) * size));
}

/** Many IDs don't fit in a URL. */
const batchSize = 50;

function getTableFilter<T extends ObjectWithId>(selection: TableActionSelection<T>) {
    return selection.filterWithoutSelection === undefined ? selection.filter.filter : selection.filterWithoutSelection;
}

/** Fetches the rows with these IDs that match the filter and search. */
export async function fetchMatchingRows<T extends ObjectWithId>(ids: string[], selection: TableActionSelection<T>, onProgress?: FetchAllOptions<T>['onProgress']) {
    const rows: T[] = [];
    let count = 0;
    for (const batch of getBatches(ids, batchSize)) {
        const filter = mergeFilters([getSelectionIdFilter(batch), getTableFilter(selection)]);
        rows.push(...await fetchAll(new LimitedFilteredRequest({ ...selection.filter, filter }), selection.fetcher));
        count += batch.length;
        await onProgress?.(count, ids.length);
    }
    return rows;
}

/** Leaves the unchecked rows that don't match the filter or search out of the selection. */
async function checkTickedRows<T extends ObjectWithId>(selection: TableActionSelection<T>, uncheckedIds: string[]) {
    const matches = new Set((await fetchMatchingRows(uncheckedIds, selection)).map(row => row.id));
    const leftOut = new Set(uncheckedIds.filter(id => !matches.has(id)));
    selection.markedRows = new Map([...selection.markedRows].filter(([id]) => !leftOut.has(id)));
    // An action can use the filter much later, for example to send an email. A row that is left out could match by then.
    selection.filter = new LimitedFilteredRequest({
        ...selection.filter,
        filter: mergeFilters([getSelectionIdFilter([...selection.markedRows.keys()]), getTableFilter(selection)]),
    });
    selection.leftOutIds = [...selection.leftOutIds ?? [], ...leftOut];
    selection.uncheckedIds = [];
}

/** Counts the rows that would match again without the filter and search. The others are gone, for example unsubscribed members. */
async function countHiddenRows<T extends ObjectWithId>(ids: string[], fetcher: ObjectFetcher<T>) {
    let count = 0;
    for (const batch of getBatches(ids, batchSize)) {
        const filter = mergeFilters([getSelectionIdFilter(batch), fetcher.requiredFilter ?? null]);
        count += await fetcher.fetchCount(new CountFilteredRequest({ filter }), { allowCachedRead: true });
    }
    return count;
}

export abstract class TableAction<T extends { id: string }> {
    name: string;
    description: string = '';
    icon: string;
    tooltip = '';
    enabled = () => true;
    destructive = false;

    /// Determines order
    priority: number;

    /// For grouping
    groupIndex: number;

    /**
     * Whether this table action is on a whole selection.
     * Set to false if you don't need any selection.
     * The action will be hidden if we are in selection modus on mobile
     */
    needsSelection = true;

    /**
     * If this action needs a selection, we will not automatically select all items if none is selected, or when selection mode is disabled
     */
    allowAutoSelectAll = true;

    singleSelection = false;

    childActions: (TableAction<T>[]) | (() => TableAction<T>[]) = [];
    childMenu: ComponentWithProperties | null = null;

    get hasChildActions() {
        if (this.childMenu !== null) {
            return true;
        }
        if (this.childActions instanceof Array) {
            return this.childActions.length > 0;
        } else {
            // function
            return true;
        }
    }

    isDisabled(hasSelection: boolean, _selection: TableActionSelection<T>) {
        if (!this.allowAutoSelectAll && !hasSelection && this.needsSelection) {
            return true;
        }
        return false;
    }

    getChildActions(): TableAction<T>[] {
        if (this.childActions instanceof Array) {
            return this.childActions;
        } else {
            return this.childActions();
        }
    }

    constructor(settings: Partial<TableAction<T>>) {
        this.name = settings.name ?? '';
        this.description = settings.description ?? '';
        this.icon = settings.icon ?? '';
        this.priority = settings.priority ?? 0;
        this.groupIndex = settings.groupIndex ?? 0;
        this.needsSelection = settings.needsSelection ?? true;
        this.singleSelection = settings.singleSelection ?? false;
        this.tooltip = settings.tooltip ?? this.name;
        this.enabled = settings.enabled ?? (() => true);
        this.allowAutoSelectAll = settings.allowAutoSelectAll ?? true;
        this.childActions = settings.childActions ?? [];
        this.childMenu = settings.childMenu ?? null;
        this.destructive = settings.destructive ?? false;
    }

    setGroupIndex(index: number) {
        this.groupIndex = index;
        return this;
    }

    setPriority(priority: number) {
        this.priority = priority;
        return this;
    }

    /** Whether ticked rows are, or could be, outside the filter or search. The action first has to call confirmLeftOutRows. */
    protected hasLeftOutRows(selection: TableActionSelection<T>) {
        return this.needsSelection && (!!selection.leftOutIds?.length || !!selection.uncheckedIds?.length);
    }

    /**
     * Warns about ticked rows that the action leaves out because they don't match the filter or search.
     * Returns false if the action can't continue.
     */
    protected async confirmLeftOutRows(selection: TableActionSelection<T>): Promise<boolean> {
        let hidden = 0;
        const toast = new Toast($t('%jf'), 'spinner').setHide(null);
        const timer = setTimeout(() => toast.show(), 1000);
        try {
            if (selection.uncheckedIds?.length) {
                await checkTickedRows(selection, selection.uncheckedIds);
            }
            hidden = await countHiddenRows(selection.leftOutIds ?? [], selection.fetcher);
        } finally {
            clearTimeout(timer);
            toast.hide();
        }

        const count = selection.markedRows.size;
        if (count === 0) {
            const title = hidden > 0
                ? $t('Geen enkele aangevinkte rij voldoet aan je zoekopdracht of filters')
                : $t('De aangevinkte rijen staan niet meer in deze lijst');
            const description = hidden > 0
                ? $t('Er werd niets uitgevoerd. Wis je zoekopdracht of filters als je de aangevinkte rijen wilt gebruiken.')
                : $t('Er werd niets uitgevoerd. Vink de rijen aan die je wilt gebruiken.');
            new CenteredMessage(title, description).addCloseButton().show();
            return false;
        }
        if (hidden === 0) {
            return true;
        }

        return await CenteredMessage.confirm({
            title: hidden === 1
                ? $t('1 aangevinkte rij wordt niet meegenomen')
                : $t('{count} aangevinkte rijen worden niet meegenomen', { count: hidden.toString() }),
            description: hidden === 1
                ? $t('Deze rij voldoet niet aan je zoekopdracht of filters. Wis je zoekopdracht of filters om ze toch mee te nemen.')
                : $t('Deze rijen voldoen niet aan je zoekopdracht of filters. Wis je zoekopdracht of filters om ze toch mee te nemen.'),
            confirmText: count === 1
                ? $t('Doorgaan met 1 rij')
                : $t('Doorgaan met {count} rijen', { count: count.toString() }),
            destructive: false,
        });
    }

    abstract handle(data: TableActionSelection<T>): Promise<void>;
}

export class MenuTableAction<T extends { id: string }> extends TableAction<T> {
    async handle(data: TableActionSelection<T>) {
        // Do nothing
    }
}

export class AsyncTableAction<T extends { id: string }> extends TableAction<T> {
    handler: (selection: TableActionSelection<T>) => Promise<void> | void;

    constructor(settings: Partial<TableAction<T>> & { handler: (selection: TableActionSelection<T>) => Promise<void> | void }) {
        super(settings);
        this.handler = settings.handler ?? (() => {
            throw new Error('No handler defined');
        });
    }

    async handle(selection: TableActionSelection<T>) {
        if (selection.fetcher.assertActionAccess) {
            await selection.fetcher.assertActionAccess();
        }
        if (this.hasLeftOutRows(selection)) {
            if (!await this.confirmLeftOutRows(selection)) {
                return;
            }
            // Access can be lost while the warning is open
            await selection.fetcher.assertActionAccess?.();
        }
        await this.handler(selection);
    }
}

export class InMemoryTableAction<T extends { id: string }> extends TableAction<T> {
    handler: (item: T[], wereItemsFetched: boolean, stillSelected?: () => Promise<boolean>) => Promise<void> | void;
    /** Stops a write when the selected rows are no longer the same as when the menu opened. Only for tables that read their rows from local storage. */
    private readonly requireUnchangedSelection: boolean;
    fetchLimitSettings?: FetchLimitSettings;

    /**
     * Disable the action if every item in the selection matches this filter.
     * If an async fetchAll is needed disableIfAll will be ignored.
     */
    disableIfAll?: (item: T) => boolean;

    constructor(settings: Partial<TableAction<T>> & {
        handler: InMemoryTableAction<T>['handler'];
        requireUnchangedSelection?: boolean;
        fetchLimitSettings?: FetchLimitSettings;
        disableIfAll?: (item: T) => boolean;
    }) {
        super(settings);
        this.requireUnchangedSelection = settings.requireUnchangedSelection ?? false;
        this.handler = settings.handler ?? (() => {
            throw new Error('No handler defined');
        });
        this.fetchLimitSettings = settings.fetchLimitSettings;
        this.disableIfAll = settings.disableIfAll;
    }

    override isDisabled(hasSelection: boolean, selection: TableActionSelection<T>) {
        if (super.isDisabled(hasSelection, selection)) {
            return true;
        }

        if (!this.disableIfAll) {
            return false;
        }

        // disable if all items match the disableIfAll filter
        // if an async fetchAll is needed always return false
        const items = this.getSelectionSync(selection);
        if (!items?.length) {
            return false;
        }
        return items.every(this.disableIfAll);
    }

    async fetchAll(initialRequest: LimitedFilteredRequest, objectFetcher: ObjectFetcher<T>, options?: FetchAllOptions<T>) {
        return await fetchAll(initialRequest, objectFetcher, { ...options, fetchLimitSettings: this.fetchLimitSettings });
    }

    private getRefreshSort(selection: TableActionSelection<T>) {
        // Explicit choices from a grouped list still need to match the current filter in columns.
        return selection.fetcher.getBulkSort?.(selection.filter.sort) ?? (selection.explicitGroupSelection ? selection.filter.sort : undefined);
    }

    private getSelectionSync(selection: TableActionSelection<T>) {
        if (selection.uncheckedIds?.length || this.getRefreshSort(selection)) {
            return null;
        }

        if (selection.cachedAllValues) {
            return selection.cachedAllValues;
        }

        if (selection.markedRows.size && selection.markedRowsAreSelected === true) {
            return Array.from(selection.markedRows.values());
        }

        return null;
    }

    async getSelection(selection: TableActionSelection<T>, options: FetchAllOptions<T>): Promise<{ items: T[]; wereItemsFetched: boolean }> {
        const items = this.getSelectionSync(selection);
        if (items) {
            return { items, wereItemsFetched: false };
        }
        const refreshSort = this.getRefreshSort(selection);
        if (refreshSort) {
            // Without a group sort, fetching checks membership but the user chose the order.
            const keepSelectionOrder = selection.markedRowsAreSelected && !selection.fetcher.getBulkSort?.(selection.filter.sort);
            const live = new Map(selection.markedRows);
            const pending = new Set<string>(selection.markedRowsAreSelected ? selection.markedRows.keys() : []);
            let loaded = selection.getLoadedRows?.() ?? selection.cachedAllValues ?? [];
            let indexed = loaded.length;
            for (const row of loaded) {
                live.set(row.id, row);
                if (selection.markedRowsAreSelected === null || selection.markedRows.has(row.id) === selection.markedRowsAreSelected) {
                    pending.add(row.id);
                }
            }
            const getSortValue = selection.fetcher.getSortValue?.bind(selection.fetcher);
            let refreshed = false;
            let membershipChanged = false;
            // Reconcile each page immediately. A later sync can update those rows while the next page loads.
            const onResultsReceived = (page: T[]) => {
                // Scrolling appends live rows, whereas a table reset replaces the array.
                const rows = selection.getLoadedRows?.() ?? loaded;
                if (rows !== loaded) {
                    loaded = rows;
                    indexed = 0;
                }
                for (; indexed < rows.length; indexed++) {
                    const row = rows[indexed];
                    live.set(row.id, row);
                }
                let sortChanged = false;
                for (const item of page) {
                    pending.delete(item.id);
                    const row = live.get(item.id);
                    if (row && item !== row) {
                        if (getSortValue && !sortChanged) {
                            sortChanged = refreshSort.some(({ key }) => getSortValue(row, key) !== getSortValue(item, key));
                        }
                        deepSet(row, item);
                    }
                }
                if (sortChanged) {
                    // Rebuild group boundaries before another page can leave a moved row under the wrong heading.
                    selection.invalidateQuery?.(true);
                    refreshed = true;
                }
                return options.onResultsReceived?.(page);
            };
            try {
                const fetched = await this.fetchAll(selection.filter, selection.fetcher, { ...options, onResultsReceived });
                membershipChanged = pending.size > 0;
                const total = selection.getFilteredCount?.();
                if (!selection.markedRowsAreSelected) {
                    // A new group can precede every loaded row. Only selected rows appear in the export.
                    const displayed = loaded.filter(row => !selection.markedRows.has(row.id));
                    const visible = fetched.filter(row => !selection.isRowCollapsed?.(row));
                    membershipChanged ||= displayed.some((row, index) => row.id !== visible[index]?.id)
                        || (!!selection.hasLoadedAllRows?.() && displayed.length !== visible.length);
                    if (!selection.markedRows.size && total !== null && total !== undefined) {
                        membershipChanged ||= total !== fetched.length;
                    }
                }
                if (total === loaded.length) {
                    membershipChanged ||= fetched.some(item => !live.has(item.id));
                }
                // A scan can change filter membership without changing the frozen IDs or their order.
                if (selection.isPageCurrent && !await selection.isPageCurrent()) {
                    membershipChanged = true;
                    refreshed = false;
                }
                for (const row of selection.getLoadedRows?.() ?? []) {
                    live.set(row.id, row);
                }
                if (keepSelectionOrder) {
                    const items = [...selection.markedRows.values()]
                        .filter(row => !pending.has(row.id))
                        .map(row => live.get(row.id) ?? row);
                    return { items, wereItemsFetched: true };
                }
                return { items: fetched.map(item => live.get(item.id) ?? item), wereItemsFetched: true };
            } finally {
                if (!refreshed && membershipChanged) {
                    selection.invalidateQuery?.(true);
                }
            }
        }
        const fetched = await this.fetchAll(selection.filter, selection.fetcher, options);
        return { items: fetched, wereItemsFetched: true };
    }

    /** Whether the items are still exactly the rows that were selected when the menu opened. */
    private async isSelectionUnchanged(selection: TableActionSelection<T>, items: T[]) {
        const ids = new Set(items.map(item => item.id));
        const selected = selection.markedRowsAreSelected
            ? { loadedIds: [...selection.markedRows.keys()], count: selection.markedRows.size }
            : selection.shownInverseSelection;
        // Rows on pages that were not loaded yet can only be compared by count.
        if (selected && ((selected.count !== null && ids.size !== selected.count) || selected.loadedIds.some(id => !ids.has(id)))) {
            return false;
        }
        if (await selection.isPageCurrent?.()) {
            return true;
        }
        if (selected?.count === null) {
            // Without a count there is no way to see whether rows were added or removed on other pages.
            return false;
        }
        // Something changed: read the selection again, with room for one extra row that matches now.
        const page = await selection.fetcher.fetch(new LimitedFilteredRequest({ ...selection.filter, limit: ids.size + 1 }));
        const current = new Map(page.results.map(item => [item.id, item]));
        if (current.size !== ids.size || items.some(item => !current.has(item.id))) {
            return false;
        }
        for (const item of items) {
            deepSet(item, current.get(item.id)!);
        }
        return true;
    }

    private showSelectionChanged() {
        new Toast($t('De selectie is ondertussen gewijzigd. Er werd niets aangepast. Controleer je selectie en probeer opnieuw.'), 'warning yellow').setHide(10_000).show();
    }

    async handle(data: TableActionSelection<T>) {
        if (this.needsSelection && !this.allowAutoSelectAll && data.markedRowsAreSelected === null && this.getRefreshSort(data)) {
            return;
        }
        if (this.needsSelection && data.stale) {
            this.showSelectionChanged();
            return;
        }
        if (this.hasLeftOutRows(data) && !await this.confirmLeftOutRows(data)) {
            return;
        }
        const toast: Toast = new Toast($t('%jf'), 'spinner').setHide(null);
        const timer = setTimeout(() => {
            toast.show();
        }, 1000);

        try {
            const { items, wereItemsFetched } = this.needsSelection
                ? (await this.getSelection(data, {
                        onProgress(count, total) {
                            toast.setProgress(total !== 0 ? (count / total) : 0);
                        },
                    }))
                : { items: [], wereItemsFetched: false };
            const refreshSort = this.getRefreshSort(data);
            // An export without a selection follows the filter.
            const isAutomatic = data.markedRowsAreSelected === null && this.allowAutoSelectAll;
            const checkSelection = this.requireUnchangedSelection && !isAutomatic && data.fetcher.preserveExplicitSelection === 'local';
            const stillSelected = async (isTableRefreshed = false) => {
                // The check can read the rows again, so first check that this is still allowed.
                await data.fetcher.assertActionAccess?.();
                if (await this.isSelectionUnchanged(data, items)) {
                    return true;
                }
                // Losing access or closing the table during the check is not a changed selection.
                await data.fetcher.assertActionAccess?.();
                data.stale = true;
                if (!isTableRefreshed) {
                    data.invalidateQuery?.(true);
                }
                this.showSelectionChanged();
                return false;
            };
            // A grouped read already refreshes the table when selected rows disappear.
            if (checkSelection && !await stillSelected(!!refreshSort)) {
                return;
            }
            if (this.needsSelection && !items.length && (checkSelection || refreshSort)) {
                return;
            }
            if (data.fetcher.assertActionAccess) {
                await data.fetcher.assertActionAccess();
            }
            toast.setProgress(1);
            toast.message = $t('%jg');
            if (checkSelection) {
                await this.handler(items, wereItemsFetched, () => stillSelected());
            } else {
                await this.handler(items, wereItemsFetched);
            }
        } finally {
            clearTimeout(timer);
            toast.hide();
        }
    }
}
