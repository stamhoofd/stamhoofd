import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { deepSet } from '@stamhoofd/common-encoding';

import { LimitedFilteredRequest } from '@stamhoofd/structures';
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
    isPageCurrent?: () => Promise<boolean>;
    invalidateQuery?: (membershipChanged: boolean) => void;
    /** A retry on a stale menu must not pick up a different set of rows. */
    stale?: boolean;
    /** What 'select all' contained when the menu opened. The table can load other rows while the menu stays open. */
    shownInverseSelection?: { loadedIds: string[]; count: number };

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
    /** A write must not run on only part of an explicit selection. */
    requireCompleteSelection = false;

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
        this.requireCompleteSelection = settings.requireCompleteSelection ?? false;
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
        // todo
        await this.handler(selection);
    }
}

export class InMemoryTableAction<T extends { id: string }> extends TableAction<T> {
    handler: (item: T[], wereItemsFetched: boolean, stillSelected?: () => Promise<boolean>) => Promise<void> | void;
    private readonly recheckAfterConfirmation: boolean;
    fetchLimitSettings?: FetchLimitSettings;

    /**
     * Disable the action if every item in the selection matches this filter.
     * If an async fetchAll is needed disableIfAll will be ignored.
     */
    disableIfAll?: (item: T) => boolean;

    constructor(settings: Partial<TableAction<T>> & {
        handler: InMemoryTableAction<T>['handler'];
        recheckAfterConfirmation?: boolean;
        fetchLimitSettings?: FetchLimitSettings;
        disableIfAll?: (item: T) => boolean;
    }) {
        super(settings);
        this.recheckAfterConfirmation = settings.recheckAfterConfirmation ?? false;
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
        // A menu can stay open on a row that was never marked. Check that row against the filter too.
        const localRow = this.requireCompleteSelection && selection.markedRowsAreSelected && selection.fetcher.preserveExplicitSelection === 'local';
        // Explicit choices from a grouped list still need to match the current filter in columns.
        return selection.fetcher.getBulkSort?.(selection.filter.sort) ?? (selection.explicitGroupSelection || localRow ? selection.filter.sort : undefined);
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
                    let index = 0;
                    for (const row of loaded) {
                        if (!selection.markedRows.has(row.id) && row.id !== fetched[index++]?.id) {
                            membershipChanged = true;
                            break;
                        }
                    }
                    if (!selection.markedRows.size && total !== null && total !== undefined) {
                        membershipChanged ||= total !== fetched.length;
                    }
                }
                if (total === loaded.length) {
                    membershipChanged ||= fetched.some(item => !live.has(item.id));
                }
                // A scan can change filter membership without changing the frozen IDs or their order.
                const versionChanged = selection.isPageCurrent && !await selection.isPageCurrent();
                if (versionChanged) {
                    membershipChanged = true;
                    refreshed = false;
                }
                if (this.requireCompleteSelection && selection.markedRowsAreSelected) {
                    // The explicit filter includes exactly the marked IDs. A change to another
                    // order also expires the page, so check the intersection before cancelling.
                    const needsCheck = !selection.isPageCurrent || versionChanged;
                    if (pending.size || (needsCheck && await selection.fetcher.fetchCount(selection.filter) !== selection.markedRows.size)) {
                        membershipChanged = true;
                        refreshed = false;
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

    private confirmationCheck(selection: TableActionSelection<T>, items: T[]) {
        const ids = items.map(item => item.id);
        return async () => {
            if (selection.stale) {
                return false;
            }
            let current = false;
            try {
                if (await selection.isPageCurrent?.()) {
                    current = true;
                    return true;
                }

                // An unrelated sync can expire the page while it is read, so read it again a few times.
                for (let attempt = 0; attempt < 3; attempt++) {
                    // A scan can replace an order without changing the count. Read one versioned
                    // page with room for an extra match so the check also catches additions.
                    const page = await selection.fetcher.fetch(new LimitedFilteredRequest({ ...selection.filter, limit: ids.length + 1 }));
                    const matches = new Set(page.results.map(item => item.id));
                    if (page.next || matches.size !== ids.length || !ids.every(id => matches.has(id))) {
                        return false;
                    }
                    if (await page.isCurrent?.()) {
                        current = true;
                        return true;
                    }
                }
                return false;
            } finally {
                // A failed read cannot establish membership either. Never let a retry
                // from this menu silently pick up a different set of orders.
                if (!current) {
                    selection.stale = true;
                    selection.invalidateQuery?.(true);
                }
            }
        };
    }

    /** The filter of 'select all' can match other rows by the time the action reads them. */
    private isInverseSelectionChanged(selection: TableActionSelection<T>, items: T[]) {
        const shown = selection.shownInverseSelection;
        if (!this.recheckAfterConfirmation || !shown) {
            return false;
        }
        const ids = new Set(items.map(item => item.id));
        // Rows on pages that were not loaded yet can only be compared by count.
        return ids.size !== shown.count || shown.loadedIds.some(id => !ids.has(id));
    }

    async handle(data: TableActionSelection<T>) {
        if (data.stale || (this.needsSelection && !this.allowAutoSelectAll && data.markedRowsAreSelected === null && this.getRefreshSort(data))) {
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
            const checkConfirmation = this.recheckAfterConfirmation && (data.fetcher.preserveExplicitSelection === 'local' || refreshSort);
            const isEmpty = this.needsSelection && !items.length && !!(checkConfirmation || refreshSort);
            if (isEmpty || this.isInverseSelectionChanged(data, items)) {
                if (checkConfirmation) {
                    data.stale = true;
                    // Grouped reads already refresh the table when selected orders disappear.
                    if (!refreshSort) {
                        data.invalidateQuery?.(true);
                    }
                }
                return;
            }
            toast.setProgress(1);
            toast.message = $t('%jg');
            if (checkConfirmation) {
                await this.handler(items, wereItemsFetched, this.confirmationCheck(data, items));
            } else {
                await this.handler(items, wereItemsFetched);
            }
        } finally {
            clearTimeout(timer);
            toast.hide();
        }
    }
}
