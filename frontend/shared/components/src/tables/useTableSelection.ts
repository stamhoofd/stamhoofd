import { useIsIOS } from '@stamhoofd/web-environment/WebEnvironment';
import type { TableAction, TableActionSelection } from '#tables/classes/TableAction.ts';
import { AsyncTableAction } from '#tables/classes/TableAction.ts';
import type { TableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { LimitedFilteredRequest, mergeFilters } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';
import { v4 as uuidv4 } from 'uuid';
import { useShallowMap } from './hooks/useShallowMap';
import TableActionsContextMenu from './TableActionsContextMenu.vue';

export interface TableListable {
    id: string;
}

export class VisibleRow<T> {
    id = uuidv4();
    y = 0;

    /**
      * currentIndex = null -> available for reuse
      */
    currentIndex: null | number = null;

    /**
      * value = null -> show loading indicator
      */
    value: T | null = null;

    cachedSelectionValue = false;

    skeletonPercentage = Math.random() * 0.5 + 0.5;
}

export function useTableSelection<Value extends TableListable>(
    props: { tableObjectFetcher: TableObjectFetcher<Value>; actions: TableAction<Value>[] },
    wrapColumns: Ref<boolean>,
    hasClickListener: Ref<boolean>,
    openRow: (value: Value) => Promise<void>,
) {
    const present = usePresent();
    const isIOS = useIsIOS();
    const showSelection = ref(!wrapColumns.value);
    const selectsOnClick = computed(() => !hasClickListener.value || (wrapColumns.value && showSelection.value));
    const canLeaveSelectionMode = computed(() => wrapColumns.value || !hasClickListener.value);
    const values = computed(() => props.tableObjectFetcher.objects);
    const visibleRows = ref([]) as Ref<VisibleRow<Value>[]>;

    // If the user selects a row, we'll add it in the selectedRows. But if the user selects all rows,
    // we don't want to add them all, that would be a performance hit. So'ill invert it and only save the unselected values here.
    const markedRows = useShallowMap<string, Value>();
    const isRightClicking = ref(false);
    const customFocusedRows = ref(null) as Ref<null | Set<string>>;

    /**
     * When true: only the marked rows are selected.
     * When false: all rows are selected, except the marked rows
     */
    const markedRowsAreSelected = ref(true);

    const matchingSelection = computed(() => {
        if (props.tableObjectFetcher.objectFetcher.preserveExplicitSelection !== 'server') {
            return null;
        }
        const total = props.tableObjectFetcher.totalFilteredCount;
        const loaded = values.value;
        if (total === loaded.length) {
            const count = loaded.filter(isValueSelected).length;
            return { count, all: count > 0 && count === total };
        }

        // Marks can belong to a different search. Keep possible matches until the action verifies them.
        if (markedRowsAreSelected.value) {
            return { count: markedRows.size, all: false };
        }
        const excluded = loaded.filter(row => markedRows.value.has(row.id)).length;
        const count = total === null ? Math.max(1, loaded.length - excluded) : total - excluded;
        return { count, all: markedRows.size === 0 };
    });

    const isAllSelected = computed({
        get: () => {
            if (matchingSelection.value) {
                return matchingSelection.value.all;
            }
            if (markedRowsAreSelected.value) {
                return markedRows.value.size > 0 && markedRows.value.size === (props.tableObjectFetcher.totalFilteredCount ?? values.value.length);
            } else {
                return markedRows.value.size === 0;
            }
        },
        set: (selected: boolean) => {
            markedRowsAreSelected.value = !selected;
            markedRows.clear();

            for (const visibleRow of visibleRows.value) {
                visibleRow.cachedSelectionValue = selected;
            }
        },
    });
    const hasSelection = computed(() => {
        if (matchingSelection.value) {
            return matchingSelection.value.count > 0;
        }
        if (markedRowsAreSelected.value) {
            if (markedRows.value.size > 0) {
                return true;
            }
            return false;
        }

        return (((props.tableObjectFetcher.totalFilteredCount ?? values.value.length) - markedRows.value.size) > 0);
    });

    function setShowSelection(s: boolean) {
        showSelection.value = s;
        if (!s) {
            isAllSelected.value = false;
        }
    }

    /**
     * Small security check when doing optimizations. If you are selecting individual rows,
     * then search (limit rows in memory), then we should not optimize based on the values in memory
     */
    function areAllMarkedRowsInCurrentFilter() {
        if (props.tableObjectFetcher.totalFilteredCount === props.tableObjectFetcher.objects.length) {
            const map = new Set(props.tableObjectFetcher.objects.map(i => i.id));
            for (const id of markedRows.value.keys()) {
                if (!map.has(id)) {
                    return false;
                }
            }
            return true;
        }
        return false;
    }

    function buildSelectionObject(customMarkedRows?: Value[], customMarkedRowsSelected?: boolean): TableActionSelection<Value> {
        let forceFilter = true;
        if (customMarkedRows === undefined) {
            if (showSelection.value && hasSelection.value) {
                optimizeMarkedRows(true);
                customMarkedRows = [...markedRows.value.values()] as Value[];
                customMarkedRowsSelected = markedRowsAreSelected.value;

                if (props.tableObjectFetcher.totalFilteredCount === props.tableObjectFetcher.objects.length) {
                    const map = new Set(props.tableObjectFetcher.objects.map(i => i.id));
                    // Little optimization where we remove all marked rows that are not in the current rows - as this won't make sense
                    if (customMarkedRowsSelected || props.tableObjectFetcher.objectFetcher.preserveExplicitSelection !== 'server') {
                        customMarkedRows = customMarkedRows.filter(r => map.has(r.id));
                    }
                    forceFilter = props.tableObjectFetcher.objectFetcher.preserveExplicitSelection === 'server';
                }
            }
        }

        if (customMarkedRows === undefined && showSelection.value && matchingSelection.value?.count === 0 && markedRows.size > 0) {
            // No marks match this search. Auto-select actions must not fall back to every result.
            customMarkedRows = [];
            customMarkedRowsSelected = true;
        }

        if (customMarkedRows !== undefined) {
            if (customMarkedRowsSelected === undefined) {
                customMarkedRowsSelected = true;
            }

            const idFilter = getSelectionIdFilter(customMarkedRows, !!props.tableObjectFetcher.objectFetcher.preserveExplicitSelection);
            const filter = customMarkedRowsSelected
                ? (forceFilter ? mergeFilters([idFilter, props.tableObjectFetcher.filter]) : idFilter)
                : mergeFilters([props.tableObjectFetcher.filter, customMarkedRows.length ? { $not: idFilter } : null]);

            return {
                filter: new LimitedFilteredRequest({
                    filter,
                    sort: props.tableObjectFetcher.objectFetcher.extendSort ? props.tableObjectFetcher.objectFetcher.extendSort([...props.tableObjectFetcher.sort]) : props.tableObjectFetcher.sort,
                    limit: props.tableObjectFetcher.maxLimit,
                    search: props.tableObjectFetcher.searchQuery,
                }),
                fetcher: props.tableObjectFetcher.objectFetcher,
                markedRows: new Map(customMarkedRows.map(i => [i.id, i])),
                markedRowsAreSelected: customMarkedRowsSelected ?? true,
                filterWithoutSelection: props.tableObjectFetcher.filter,
            };
        }

        // Optimization:
        // Do we have everything in memory already?
        if (props.tableObjectFetcher.totalFilteredCount === props.tableObjectFetcher.objects.length) {
            return {
                filter: new LimitedFilteredRequest({
                    filter: props.tableObjectFetcher.filter,
                    sort: props.tableObjectFetcher.objectFetcher.extendSort ? props.tableObjectFetcher.objectFetcher.extendSort([...props.tableObjectFetcher.sort]) : props.tableObjectFetcher.sort,
                    limit: props.tableObjectFetcher.maxLimit,
                    search: props.tableObjectFetcher.searchQuery,
                }),
                fetcher: props.tableObjectFetcher.objectFetcher,
                cachedAllValues: props.tableObjectFetcher.objects,
                markedRows: new Map(),
                markedRowsAreSelected: null,
            };
        }

        return {
            filter: new LimitedFilteredRequest({
                filter: props.tableObjectFetcher.filter,
                sort: props.tableObjectFetcher.objectFetcher.extendSort ? props.tableObjectFetcher.objectFetcher.extendSort([...props.tableObjectFetcher.sort]) : props.tableObjectFetcher.sort,
                limit: props.tableObjectFetcher.maxLimit,
                search: props.tableObjectFetcher.searchQuery,
            }),
            fetcher: props.tableObjectFetcher.objectFetcher,
            markedRows: new Map(),
            markedRowsAreSelected: null,
        };
    }

    let lastRowIndex: number | null = null;
    let shiftStack: number[] = [];
    /**
     * Set shifted values to true or false
     */
    let shiftMode = true;

    function toggleRow(row: VisibleRow<Value>, setValue: boolean | null = null) {
        lastRowIndex = row.currentIndex;
        const v = setValue ?? !getSelectionValue(row);
        shiftStack = [];
        shiftMode = v;
        setSelectionValue(row, v);
    }

    async function onClickRow(row: VisibleRow<Value>, event: MouseEvent) {
        if (event.metaKey || event.ctrlKey) {
            // Multi select rows
            toggleRow(row);
            event.preventDefault();
            return;
        }

        // Shift has lower priority over ctrl/meta
        if (event.shiftKey && row.currentIndex !== null) {
            // Select all between current selection and end selection
            if (lastRowIndex === null) {
                toggleRow(row);
                return;
            }
            const s = lastRowIndex;
            const e = row.currentIndex;
            const startIndex = Math.min(s, e);
            const endIndex = Math.max(s, e);

            // Revert all shiftstack items
            for (const index of shiftStack) {
                const r = visibleRows.value.find(r => r.currentIndex === index);
                if (r) {
                    setSelectionValue(r, !shiftMode);
                } else {
                    const v = values.value[index] ?? null;
                    if (v) {
                        setInvisibleSelectionValue(v, !shiftMode);
                    }
                }
            }

            shiftStack = [];
            for (let i = startIndex; i <= endIndex; i++) {
                const r = visibleRows.value.find(r => r.currentIndex === i);
                if (r) {
                    setSelectionValue(r, shiftMode);
                    shiftStack.push(i);
                } else {
                    const v = values.value[i] ?? null;
                    if (v) {
                        setInvisibleSelectionValue(v, shiftMode);
                        shiftStack.push(i);
                    }
                }
            }
            return;
        }

        if (selectsOnClick.value) {
            // On mobile, tapping a column means selecting it when we are in editing modus
            toggleRow(row);
            return;
        }

        if (row.value) {
            await openRow(row.value);
        }
    }

    async function onRightClickRow(row: VisibleRow<Value>, event: MouseEvent | TouchEvent) {
        if (!row.value) {
            return;
        }

        if (wrapColumns.value && !showSelection.value && !isIOS) {
            // On Android, the default long press action is switching to editing mode
            setSelectionValue(row, true);
            setShowSelection(true);
            return;
        }

        isRightClicking.value = true;
        const filteredActions = props.actions.filter(a => a.needsSelection);
        let selection: TableActionSelection<Value>;

        if (row.cachedSelectionValue && showSelection.value) {
            // Use full selection
            selection = buildSelectionObject();

            filteredActions.push(new AsyncTableAction({
                name: $t('%12A'),
                groupIndex: 1,
                priority: 10,
                handler: () => {
                    // Clear selection
                    isAllSelected.value = false;
                },
            }));

            customFocusedRows.value = null;
        } else {
            selection = buildSelectionObject([row.value!], true);

            // Only focus this row
            // Add select action
            filteredActions.push(new AsyncTableAction({
                name: $t('%jc'),
                groupIndex: !showSelection.value ? -1 : 1,
                priority: 10,
                handler: () => {
                    setSelectionValue(row, true);
                    setShowSelection(true);
                },
            }));

            customFocusedRows.value = new Set([row.value.id]);
        }

        // Show a context menu to select the available columns
        const displayedComponent = new ComponentWithProperties(TableActionsContextMenu, {
            x: 'changedTouches' in event ? event.changedTouches[0].pageX : event.clientX,
            y: 'changedTouches' in event ? event.changedTouches[0].pageY : event.clientY,
            actions: filteredActions,
            onDismiss: () => {
                isRightClicking.value = false;
            },
            selection,
        });

        await present(displayedComponent.setDisplayStyle('overlay'));
    }

    function isValueSelected(value: Value) {
        const found = markedRows.value.has(value.id);

        if (markedRowsAreSelected.value) {
            return found;
        } else {
            return !found;
        }
    }

    function isRowFocused(row: VisibleRow<Value>) {
        if (!isRightClicking.value) {
            return false;
        }

        if (customFocusedRows.value !== null) {
            if (!row.value) {
                return false;
            }
            return customFocusedRows.value.has(row.value.id);
        }

        return row.cachedSelectionValue;
    }

    function getSelectionValue(row: VisibleRow<Value>) {
        const value = row.value;
        if (!value) {
            return isAllSelected.value;
        }

        return isValueSelected(value);
    }

    function setSelectionValue(row: VisibleRow<Value>, selected: boolean) {
        const value = row.value;
        if (!value) {
            return;
        }
        setInvisibleSelectionValue(value, selected);
        row.cachedSelectionValue = selected;
    }

    function setInvisibleSelectionValue(value: Value, selected: boolean) {
        if (selected) {
            if (markedRowsAreSelected.value) {
                markedRows.set(value.id, value);
            } else {
                markedRows.delete(value.id);
            }
        } else {
            if (!markedRowsAreSelected.value) {
                markedRows.set(value.id, value);
            } else {
                markedRows.delete(value.id);
            }
        }

        // Optimize marked rows
        optimizeMarkedRows();
    }

    function optimizeMarkedRows(force = false) {
        if (props.tableObjectFetcher.objectFetcher.preserveExplicitSelection) {
            return;
        }
        if (markedRows.size < 10) {
            // Leave for later
            return;
        }

        if (markedRows.size < 500 && !force) {
            // Leave for later
            return;
        }

        // Invert if that are less marked rows
        if (areAllMarkedRowsInCurrentFilter()) {
            const unmarkedRows = props.tableObjectFetcher.objects.filter(i => !markedRows.value.has(i.id));
            if (unmarkedRows.length < markedRows.size) {
                const m = new Map<string, Value>();
                for (const v of unmarkedRows) {
                    m.set(v.id, v);
                }
                markedRows.value = m;
                markedRowsAreSelected.value = !markedRowsAreSelected.value;
            }
        }
    }

    function getExpectedSelectionLength(): number {
        if (!showSelection.value || !hasSelection.value) {
            return props.tableObjectFetcher.totalFilteredCount ?? values.value.length ?? 0;
        }

        if (matchingSelection.value) {
            return matchingSelection.value.count;
        }
        if (markedRowsAreSelected.value) {
            return markedRows.value.size;
        } else {
            return (props.tableObjectFetcher.totalFilteredCount ?? values.value.length ?? 0) - markedRows.value.size;
        }
    }

    return {
        showSelection, selectsOnClick, canLeaveSelectionMode, setShowSelection, hasSelection, isAllSelected,
        buildSelectionObject, getExpectedSelectionLength,
        visibleRows, getSelectionValue, isRowFocused, toggleRow, onClickRow, onRightClickRow,
    };
}

// The SQL filter compiler accepts at most 1,000 values per $in.
function getSelectionIdFilter(rows: TableListable[], splitLargeSelections = false): StamhoofdFilter {
    const ids = rows.map(row => row.id);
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
