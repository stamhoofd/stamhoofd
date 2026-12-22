import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { deepSet } from '@stamhoofd/common-encoding';

import type { LimitedFilteredRequest, StamhoofdFilter } from '@stamhoofd/structures';
import type { FetchAllOptions, FetchLimitSettings, ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import { fetchAll } from '#tables/classes/ObjectFetcher.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

type ObjectWithId = { id: string };

// The SQL filter compiler accepts at most 1,000 values per $in.
export function getSelectionIdFilter(ids: string[], splitLargeSelections = false): StamhoofdFilter {
    const limit = 1000;
    if (!splitLargeSelections || ids.length <= limit) {
        return { id: { $in: ids } };
    }
    const parts: StamhoofdFilter[] = [];
    for (let start = 0; start < ids.length; start += limit) {
        parts.push({ id: { $in: ids.slice(start, start + limit) } });
    }
    return { $or: parts };
}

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
    /** Null when the menu opened before the grouped page was available. */
    isPageCurrent?: (() => Promise<boolean>) | null;
    isRowCollapsed?(row: T): boolean;
    invalidateQuery?: (membershipChanged: boolean) => void;
    /** A retry on a stale menu must not pick up a different set of rows. */
    stale?: boolean;
    /** What 'select all' contained when the menu opened, without a count while that is still loading. The table can load other rows while the menu stays open. */
    shownInverseSelection?: { loadedIds: string[]; count: number | null };
    onStaleSelection?: () => void;
    /** Keep the resolved selection across page reloads while an action dialog is open. */
    rememberSelection?: (ids: string[]) => void;

    // Manually selected rows that are already in memory
    markedRows: Map<string, T>;

    /**
     * When true: only the marked rows are selected.
     * When false: all rows are selected, except the marked rows
     */
    markedRowsAreSelected: boolean | null;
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

        if (selection.isPageCurrent === null && this.requiresCurrentSelection(selection)) {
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

    private requiresCurrentSelection(selection: TableActionSelection<T>) {
        const local = selection.fetcher.preserveExplicitSelection === 'local';
        if (local && this.destructive && selection.markedRowsAreSelected === true) {
            // A payment recorded between pages can change the warning before deletion.
            return true;
        }
        return selection.markedRowsAreSelected === false && (local || this.destructive || !this.allowAutoSelectAll);
    }

    private getRefreshSort(selection: TableActionSelection<T>) {
        // Explicit choices from a grouped list still need to match the current filter in columns.
        return selection.fetcher.getBulkSort?.(selection.filter.sort) ?? (selection.explicitGroupSelection ? selection.filter.sort : undefined);
    }

    private getSelectionSync(selection: TableActionSelection<T>) {
        if (this.getRefreshSort(selection)) {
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
            if (selection.markedRowsAreSelected && !selection.markedRows.size) {
                return { items: [], wereItemsFetched: false };
            }
            // Without a group sort, fetching checks membership but the user chose the order.
            const grouped = !!selection.fetcher.getBulkSort?.(selection.filter.sort);
            const keepSelectionOrder = selection.markedRowsAreSelected && !grouped;
            const requiresCurrentSelection = this.requiresCurrentSelection(selection);
            if (requiresCurrentSelection && selection.isPageCurrent === null) {
                return { items: [], wereItemsFetched: false };
            }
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
                // Column actions fetch by ID, which need not match the displayed order.
                if (grouped && !selection.markedRowsAreSelected) {
                    // A new group can precede every loaded row. Only selected rows appear in the export.
                    let index = 0;
                    for (const row of loaded) {
                        if (selection.markedRows.has(row.id)) {
                            continue;
                        }
                        while (index < fetched.length && selection.isRowCollapsed?.(fetched[index])) {
                            index++;
                        }
                        if (row.id !== fetched[index++]?.id) {
                            membershipChanged = true;
                            break;
                        }
                    }
                    // A previously collapsed order may now sort after the last visible row.
                    if (!membershipChanged && selection.hasLoadedAllRows?.()) {
                        while (index < fetched.length && selection.isRowCollapsed?.(fetched[index])) {
                            index++;
                        }
                        membershipChanged = index < fetched.length;
                    }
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
                    // Explicit local select-all stays tied to the menu snapshot even without exclusions.
                    if (requiresCurrentSelection) {
                        selection.onStaleSelection?.();
                        return { items: [], wereItemsFetched: true };
                    }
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
            const checkSelection = this.requireUnchangedSelection && data.fetcher.preserveExplicitSelection === 'local';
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
