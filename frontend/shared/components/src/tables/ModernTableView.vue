<template>
    <div class="modern st-view full-width table-view background" data-testid="table">
        <STNavigationBar :add-shadow="wrapColumns" :title="title" :disable-pop="true" :class="{'has-sticky-sibling': !wrapColumns}">
            <template #left>
                <button v-if="canLeaveSelectionMode && isMobile && showSelection && !isIOS" type="button" class="button icon close" @click="setShowSelection(false)" />
                <button v-else-if="canLeaveSelectionMode && showSelection && isIOS" type="button" class="button navigation" @click="isAllSelected = !isAllSelected">
                    <template v-if="isAllSelected">
                        {{ $t('%126') }}
                    </template>
                    <template v-else>
                        {{ $t('%eH') }}
                    </template>
                </button>
                <BackButton v-else-if="canPop" @click="pop()">
                    {{ backHint || $t('%Vz') }}
                </BackButton>
            </template>
            <template #right>
                <template v-if="!(isIOS && showSelection)">
                    <button v-for="(action, index) of filteredActions" :key="index" v-tooltip="action.tooltip" type="button" :class="'button icon '+action.icon" :disabled="action.needsSelection && ((showSelection && isMobile) || !action.allowAutoSelectAll) && !hasActionSelection" @click="handleAction(action, $event)" />
                </template>

                <template v-if="showSelection && isIOS && canLeaveSelectionMode">
                    <button v-if="canLeaveSelectionMode" key="iOSDone" v-tooltip="$t('%jb')" type="button" class="button icon navigation highlight success" :aria-label="$t('%jb')" @click="setShowSelection(false)" />
                </template>
                <button v-else-if="!showSelection && isIOS && false" key="iOSSelect" type="button" class="button navigation" @click="setShowSelection(true)">
                    {{ $t('%jc') }}
                </button>
                <button v-else key="actions" v-long-press="(e: any) => showActions(true, e)" type="button" class="button icon more" data-testid="more-button" @click.prevent="showActions(true, $event)" @contextmenu.prevent="showActions(true, $event)" />
            </template>
        </STNavigationBar>

        <main>
            <div ref="headerElement" class="container">
                <h1 class="style-navigation-title with-icons">
                    <span>{{ title }}</span>
                    <button v-if="props.tableObjectFetcher.totalCount !== null && props.tableObjectFetcher.objectFetcher.isOffline" v-tooltip="$t('%17b')" type="button" class="button icon earth-off red" data-testid="offline-icon" @click="refreshOnline" />
                    <span v-if="titleSuffix" class="title-suffix">
                        {{ titleSuffix }}
                    </span>
                </h1>
                <slot />

                <STSearchBar v-model="searchQuery">
                    <template v-if="canFilter || displayPreferences" #default>
                        <STFilterButton
                            v-if="canFilter"
                            ref="filterButton"
                            :active="filterButtonActive"
                            @click="editFilter"
                        />
                        <TableDisplayButton
                            v-if="displayPreferences"
                            :preferences="displayPreferences" :columns="reactiveColumns" :mobile="isMobile"
                            :has-list-row="hasListRow" :list-fields="listFields"
                            :sort-by="sortBy" :sort-direction="sortDirection" @sort="setSort"
                        />
                    </template>
                </STSearchBar>

                <ListFilterPills :filter="pillsFilter" @add="editFilter" />
            </div>

            <TableListBody
                v-if="list && preferences && listRow"
                :fetcher="tableObjectFetcher"
                :grouping="preferences.grouping.value"
                :collapsed-keys="preferences.collapsedKeys.value"
                @collapse="setCollapsed"
                :selection="selection"
                :name="listRow.getTitle"
                :thumbnail="$slots['list-row-left'] ? 'circle' : (listThumbnail ? listThumbnail.radius ?? 'square' : undefined)"
                :compact="!listRow.hasSeveralLines"
            >
                <template v-if="$slots['list-row-left'] || listThumbnail" #left="{ row }">
                    <slot name="list-row-left" :row="row">
                        <TableListThumbnail v-if="listThumbnail" v-bind="listThumbnail.get(row)" size="large" />
                    </slot>
                </template>
                <template #default="{ row }">
                    <TableListRow :row="row" :columns="rowColumns" :list-row="listRow" />
                </template>
            </TableListBody>
            <TableColumnsBody
                v-show="!list"
                :inactive="list"
                ref="columnsBody"
                :table-object-fetcher="tableObjectFetcher"
                :column-configuration-id="columnConfigurationId"
                :prefix-column="prefixColumn"
                :selection="selection"
                :state="columnState"
                @head-context-menu="onTableHeadRightClick"
            />

            <p v-if="errorMessage" class="error-box with-button">
                {{ errorMessage }}

                <button v-if="offerClearFilters" class="button text" type="button" @click="clearFilter">
                    {{ activeFilterCount === 1 ? $t('%aEq') : $t('%aFY') }}
                </button>
                <button v-else class="button text" type="button" @click="refresh">
                    {{ $t('%Y9') }}
                </button>
            </p>

            <p v-else-if="totalFilteredCount === 0 && totalItemsCount === 0 && tableObjectFetcher.objectFetcher.isOffline" class="error-box icon earth-off with-button">
                {{ $t('%gT') }}

                <button class="button text" type="button" @click="refreshOnline">
                    {{ $t('%1EU') }}
                </button>
            </p>
            <p v-else-if="totalFilteredCount === 0 && totalItemsCount === 0" class="info-box">
                <slot name="empty" />
            </p>
            <p v-else-if="totalFilteredCount === 0 && activeFilterCount === 0" class="info-box">
                {{ $t('%gF') }}
            </p>
            <p v-else-if="totalFilteredCount === 0" class="info-box with-button">
                {{ activeFilterCount === 1 ? $t('%aG1') : $t('%aEk') }}

                <button class="button text" type="button" @click="clearFilter">
                    {{ activeFilterCount === 1 ? $t('%aEq') : $t('%aFY') }}
                </button>
            </p>
        </main>

        <STButtonToolbar v-if="isIOS && isMobile && showSelection && filteredActions.length">
            <button v-for="(action, index) of filteredActions" :key="index" type="button" class="button text small column selected" :disabled="action.needsSelection && (showSelection || !action.allowAutoSelectAll) && !hasActionSelection" @click="action.needsSelection && (showSelection || !action.allowAutoSelectAll) && !hasActionSelection ? undefined : handleAction(action, $event)">
                <span :class="'icon '+action.icon" />
            </button>

            <template #right>
                <button v-long-press="(e: any) => showActions(false, e)" type="button" class="button text small column selected" data-testid="more-button" @click="showActions(false, $event)">
                    <span class="icon more" />
                </button>
            </template>
        </STButtonToolbar>
    </div>
</template>

<script lang="ts" setup generic="Value extends TableListable">
import { reportBrowserException } from '#errors/reportCaughtException';
import ListFilterPills from '#filters/components/ListFilterPills.vue';
import { useListFilter } from '#filters/components/useListFilter.ts';
import { isRefusedFilterError } from '#filters/isRefusedFilterError.ts';
import { GroupUIFilter, GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import type { UIFilter, UIFilterBuilders } from '#filters/UIFilter.ts';
import { useUIFilterInUrl } from '#filters/useUIFilterInUrl.ts';
import { useContext } from '#hooks/useContext.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { useIsIOS, useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import { useVisibilityChange } from '#hooks/useVisibilityChange.ts';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import { useHideTabBar } from '@stamhoofd/ui/navigation/useHideTabBar.ts';
import STSearchBar from '@stamhoofd/ui/inputs/STSearchBar.vue';
import { useResizeObserver } from '@stamhoofd/ui/hooks/useResizeObserver.ts';
import BackButton from '#navigation/BackButton.vue';
import STButtonToolbar from '#navigation/STButtonToolbar.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Column } from '#tables/classes/Column.ts';
import type { ListRow } from '#tables/classes/ListRow.ts';
import type { TableAction } from '#tables/classes/TableAction.ts';
import { AsyncTableAction, MenuTableAction } from '#tables/classes/TableAction.ts';
import type { TableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import type { TableSlots, TableViewMode } from '#tables/hooks/useTableViewPreferences';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import { isSimpleError, isSimpleErrors, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { ComponentWithProperties, defineRoute, useCanPop, useNavigate, usePop, usePresent } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Request } from '@stamhoofd/common-networking';
import { isEmptyFilter, LimitedFilteredRequest, mergeFilters, SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Component, ComputedRef, Ref } from 'vue';
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, reactive, ref, watch, watchEffect } from 'vue';

import ColumnSelectorContextMenu from './ColumnSelectorContextMenu.vue';
import ColumnSortingContextMenu from './ColumnSortingContextMenu.vue';
import TableActionsContextMenu from './TableActionsContextMenu.vue';
import TableColumnsBody from './TableColumnsBody.vue';
import TableDisplayButton from './TableDisplayButton.vue';
import TableListBody from './TableListBody.vue';
import TableListRow from './TableListRow.vue';
import TableListThumbnail from './TableListThumbnail.vue';
import { type TableListable, useTableSelection } from './useTableSelection';

export type { TableListable } from './useTableSelection';

const props = withDefaults(
    defineProps<{
        title: string;
        backHint?: string | null;
        actions?: TableAction<Value>[];
        estimatedRows?: number | null;
        tableObjectFetcher: TableObjectFetcher<Value>;
        filterBuilders?: UIFilterBuilders | null;
        columnConfigurationId: string;
        /** Scope list fields separately when multiple groups share a column layout. */
        listConfigurationId?: string;

        // warning: do not use as these are not reactive
        allColumns: Column<Value, any>[];
        /** Configurable fields of a list row, independent of the legacy column configuration. */
        listFields?: readonly Column<Value, any>[];
        /** What the list view shows of a row. */
        listRow?: ListRow<Value>;
        /** The view on a wide screen until the user chooses another one. A phone always shows the list. */
        defaultView?: TableViewMode;
        prefixColumn?: Column<Value, any> | null;
        defaultSortColumn?: Column<Value, any> | null;
        defaultSortDirection?: SortItemDirection | null;
        defaultFilter?: StamhoofdFilter | null;
        /**
         * The search this table starts with, e.g. the one a user already typed in the table they came
         * from.
         */
        defaultSearch?: string | null;
        route?: {
            component: () => Promise<Component>;
            objectKey: string;
            getProperties?: (object: Value) => Record<string, any>;
        } | null;
    }>(), {
        backHint: null,
        estimatedRows: null,
        filterBuilders: null,
        defaultView: 'list',
        prefixColumn: null,
        defaultSortColumn: null,
        defaultSortDirection: null,
        actions: () => [],
        defaultFilter: null,
        defaultSearch: null,
        route: null,
    },
);

enum Routes {
    Object = 'Object',
}

const isSmallWindow = useIsMobile();

function getPropertiesForRoute(object: Value) {
    return {
        ...(props.route!.getProperties?.(object) ?? {}),
        [props.route!.objectKey]: object,
        getNext,
        getPrevious,
    };
}

if (props.route) {
    defineRoute({
        name: Routes.Object,
        url: '@id',
        component: async () => await props.route!.component(),
        params: {
            id: String,
        },
        // In a small window the object is pushed, so it gets a back button
        ...(isSmallWindow ? { show: true as const } : { present: 'popup' as const }),
        paramsToProps: async (params) => {
            // Fetch event
            const objects = await props.tableObjectFetcher.objectFetcher.fetch(
                new LimitedFilteredRequest({
                    filter: {
                        id: params.id,
                    },
                    limit: 1,
                    sort: props.tableObjectFetcher.objectFetcher.extendSort ? props.tableObjectFetcher.objectFetcher.extendSort([]) : [],
                }),
            );

            if (objects.results.length === 1) {
                return getPropertiesForRoute(objects.results[0]);
            }
            Toast.error($t('%125')).show();
            throw new Error('Not found');
        },

        propsToParams(routeProps) {
            if (!(props.route!.objectKey in routeProps) || typeof routeProps[props.route!.objectKey] !== 'object' || routeProps[props.route!.objectKey] === null) {
                throw new Error('Missing object');
            }
            const object = routeProps[props.route!.objectKey];

            return {
                params: {
                    id: object.id,
                },
            };
        },
    });
}

const $navigate = useNavigate();

const reactiveColumns = reactive(props.allColumns) as Column<Value, any>[];
const showPrefix = computed(() => props.prefixColumn !== null && wrapColumns.value && props.prefixColumn.enabled);
const enabledColumns = computed(() => reactiveColumns.filter(c => c.enabled).sort((a, b) => a.index - b.index)) as ComputedRef<Column<Value, any>[]>;
const columns = computed(() => enabledColumns.value.filter(c => !showPrefix.value || c.id !== props.prefixColumn?.id));

const canPop = useCanPop();
const pop = usePop();
const present = usePresent();

const deviceWidth = useDeviceWidth();
const isMobile = computed(() => deviceWidth.value < 600);
// Without a back button (the first view of a tab), the tab bar is the only way to leave the table
useHideTabBar({ whileVisible: () => isMobile.value && canPop.value, whileCovered: isMobile });
defineSlots<TableSlots<Value>>();
const listFields = props.listFields ?? reactiveColumns;
const hasListRow = !!props.listRow;
const preferences = useContext().value ? useTableViewPreferences(props.columnConfigurationId, listFields, isMobile, hasListRow, props.listConfigurationId, props.listRow?.isDefaultField, props.defaultView) : null;
const displayPreferences = computed(() => hasListRow && preferences?.mode.value ? preferences : null);
const list = computed(() => hasListRow && preferences?.mode.value === 'list');
const rowColumns = computed(() => {
    const grouped = preferences?.grouping.value?.column;
    const fields = preferences?.listColumns.value ?? [];
    return grouped?.group?.replacesField ? fields.filter(column => column.id !== grouped.id) : fields;
});
const listThumbnail = computed(() => {
    const thumbnail = props.listRow?.thumbnail;
    const isVisible = !thumbnail?.field || preferences?.listColumns.value.some(column => column.id === thumbnail.field);
    return isVisible ? thumbnail : undefined;
});
const supportsGrouping = computed(() => hasListRow && !!preferences?.mode.value && listFields.some(column => column.group));

const wrapColumns = isMobile;

const isIOS = useIsIOS();
const titleSuffix = computed(() => {
    // After an error before the number of results was known, the total alone would read as the result
    if (props.tableObjectFetcher.totalCount === null || (props.tableObjectFetcher.errorState && props.tableObjectFetcher.totalFilteredCount === null)) {
        return '';
    }

    const count = Formatter.integer(props.tableObjectFetcher.totalCount);

    if (props.tableObjectFetcher.totalFilteredCount !== null && props.tableObjectFetcher.totalFilteredCount !== props.tableObjectFetcher.totalCount) {
        const filtered = Formatter.integer(props.tableObjectFetcher.totalFilteredCount);
        return `${filtered} van ${count}`;
    }

    return count;
});

const instance = getCurrentInstance();
const hasClickListener = computed(() => !!instance?.vnode.props?.onClick || props.route !== null);
const selection = useTableSelection(props, wrapColumns, hasClickListener, openRow, supportsGrouping, (row) => {
    const group = list.value ? preferences?.grouping.value?.column.group : null;
    return !!group && !!preferences?.collapsedKeys.value.includes(group.getKey(row));
});
const { showSelection, canLeaveSelectionMode, setShowSelection, hasActionSelection, isAllSelected, buildMenuSelection, cancelOpeningMenu, getExpectedSelectionLength } = selection;
const columnsBody = ref<{ saveColumnConfiguration: () => void; remeasurePosition: () => void } | null>(null);

// Includes the prefix column, so a table opens with the same order on every screen size
const sortBy = ref(props.defaultSortColumn ?? enabledColumns.value.find(c => c.allowSorting)) as Ref<Column<Value, any>>;
const sortDirection = ref(props.defaultSortDirection ?? SortItemDirection.ASC) as Ref<SortItemDirection>;

const values = computed(() => props.tableObjectFetcher.objects);
// Reloading rows invalidates positional ranges, but not the selected IDs.
const groupSortKey = computed(() => {
    const column = preferences?.grouping.value?.column;
    return column?.group?.sortKey ?? column?.id;
});
watch([groupSortKey, () => preferences?.grouping.value?.direction, values], ([group], [previous]) => {
    if (supportsGrouping.value || group !== undefined || previous !== undefined) {
        selection.resetRange();
    }
});

const searchQuery = ref(props.defaultSearch ?? '');
function readDefaultFilter(): UIFilter | null {
    const builder = props.filterBuilders?.[0];
    if (!builder || !props.defaultFilter) {
        return null;
    }
    return builder instanceof GroupUIFilterBuilder ? builder.fromStoredFilter(props.defaultFilter) : builder.fromFilter(props.defaultFilter);
}
const selectedUIFilter = ref(readDefaultFilter()) as Ref<null | UIFilter>;
if (props.filterBuilders?.length) {
    useUIFilterInUrl(selectedUIFilter, props.filterBuilders);
}

watchEffect(() => {
    props.tableObjectFetcher.setSearchQuery(searchQuery.value);
    const filter = selectedUIFilter.value ? selectedUIFilter.value.build() : null;
    props.tableObjectFetcher.setFilter(filter);
});

const sortedActions = computed(() => {
    return props.actions.slice().sort((a, b) => {
        if (a.groupIndex !== b.groupIndex) {
            return a.groupIndex - b.groupIndex;
        }
        return b.priority - a.priority;
    });
});

const filteredActions = computed(() => {
    let maximum = 3;

    if (isIOS && isMobile.value && !showSelection.value) {
        maximum = 1;
    }

    if (!isMobile.value || !showSelection.value) {
        return sortedActions.value.filter(action => action.enabled() && !action.singleSelection && (!action.needsSelection || action.allowAutoSelectAll)).slice(0, maximum);
    }

    return sortedActions.value.filter((action) => {
        return action.enabled() && action.needsSelection && !action.singleSelection && (!action.needsSelection || action.allowAutoSelectAll);
    }).slice(0, maximum);
});

function getColumnContextMenu() {
    return new ComponentWithProperties(ColumnSelectorContextMenu, {
        columns: reactiveColumns,
    });
}

function setSort(column: Column<Value, any>, direction: SortItemDirection) {
    sortBy.value = column;
    sortDirection.value = direction;
    columnsBody.value?.saveColumnConfiguration();
}

function getSortingContextMenu() {
    return new ComponentWithProperties(ColumnSortingContextMenu, {
        columns: reactiveColumns,
        sortBy: sortBy.value,
        sortDirection: sortDirection.value,
        setSort,
    });
}

async function showActions(isOnTop: boolean, event: MouseEvent) {
    const el = event.currentTarget as HTMLElement;
    const result = buildMenuSelection();
    const menuSelection = result instanceof Promise ? await result : result;
    if (!menuSelection) {
        return;
    }
    const bounds = el.getBoundingClientRect();

    const actions = (isMobile.value && showSelection.value ? props.actions.filter(a => a.needsSelection) : props.actions.slice());

    // Also add select all actions
    if (!showSelection.value) {
        // Add select action
        actions.push(new AsyncTableAction({
            name: $t('%jc'),
            groupIndex: -1,
            priority: 10,
            needsSelection: false,
            handler: () => {
                showSelection.value = true;
            },
        }));
    }

    // Add select all action
    if (!isAllSelected.value) {
        actions.push(new AsyncTableAction({
            name: $t('%eH'),
            groupIndex: -1,
            priority: 9,
            needsSelection: false,
            handler: () => {
                showSelection.value = true;
                isAllSelected.value = true;
            },
        }));
    } else {
        actions.push(new AsyncTableAction({
            name: $t('%126'),
            groupIndex: -1,
            priority: 9,
            needsSelection: false,
            handler: () => {
                isAllSelected.value = false;
            },
        }));
    }

    if (!list.value) {
        actions.push(new MenuTableAction({
            name: wrapColumns.value ? $t('%127') : $t('%128'),
            groupIndex: -1,
            priority: 8,
            childMenu: getColumnContextMenu(),
        }));
    }

    actions.push(new MenuTableAction({
        name: $t('%129'),
        groupIndex: -1,
        priority: 7,
        childMenu: getSortingContextMenu(),
    }));

    const displayedComponent = new ComponentWithProperties(TableActionsContextMenu, {
        x: bounds.right,
        y: bounds.top + (isOnTop ? el.offsetHeight : 0),
        xPlacement: 'left',
        yPlacement: isOnTop ? 'bottom' : 'top',
        anchor: el,
        actions,
        ...menuSelection,
    });
    // displayedComponent.forceCanHaveFocus = true;
    await present(displayedComponent.setDisplayStyle('overlay'));
}

async function onTableHeadRightClick(event: MouseEvent) {
    // Show a context menu to select the available columns
    const displayedComponent = getColumnContextMenu();
    displayedComponent.properties.x = event.clientX;
    displayedComponent.properties.y = event.clientY;
    // displayedComponent.forceCanHaveFocus = true;
    await present(displayedComponent.setDisplayStyle('overlay'));
}

const errorMessage = computed(() => {
    if (props.tableObjectFetcher.errorState) {
        const errors = props.tableObjectFetcher.errorState;

        let simpleErrors!: SimpleErrors;
        if (isSimpleError(errors)) {
            simpleErrors = new SimpleErrors(errors);
        } else if (isSimpleErrors(errors)) {
            simpleErrors = errors;
        } else {
            simpleErrors = new SimpleErrors(new SimpleError({
                code: 'unknown_error',
                message: errors.message,
            }));
        }

        return simpleErrors.getHuman();
    }

    return null;
});

const lastRefresh = ref(new Date());
function refresh() {
    lastRefresh.value = new Date();
    props.tableObjectFetcher.reset(true, true);
}

function refreshOnline() {
    props.tableObjectFetcher.objectFetcher.prepareOnlineRetry?.();
    refresh();
}

const lastFilteredCount = ref(null) as Ref<number | null>;

watchEffect(() => {
    if (props.tableObjectFetcher.totalFilteredCount !== null) {
        lastFilteredCount.value = props.tableObjectFetcher.totalFilteredCount;
    }
});

const totalFilteredCount = computed(() => {
    if (errorMessage.value) {
        return 0;
    }
    return props.tableObjectFetcher.totalFilteredCount ?? lastFilteredCount.value ?? Math.max(1, props.estimatedRows ?? 30);
});
const totalItemsCount = computed(() => props.tableObjectFetcher.totalCount);

/**
 * The number of filters the user chose, as in the pills: a search is not a filter. Not `activeFilterCount` of
 * useListFilter: a table also names its default filter when it has no results.
 */
const activeFilterCount = computed(() => {
    const filter = selectedUIFilter.value;
    if (!filter || isEmptyFilter(filter.build())) {
        return 0;
    }
    return filter instanceof GroupUIFilter ? filter.filters.length : 1;
});

/** An unknown filter, or a filter the server refused (such as a group the admin cannot read): trying again won't help. */
const offerClearFilters = computed(() => hasUnknownFilter.value || (activeFilterCount.value > 0 && isRefusedFilterError(props.tableObjectFetcher.errorState)));

const columnState = { reactiveColumns, columns, showPrefix, wrapColumns, sortBy, sortDirection, lastFilteredCount, totalFilteredCount };

const collapsedFilter = computed(() => {
    const group = list.value ? preferences?.grouping.value?.column.group : null;
    return group && preferences ? mergeFilters(preferences.collapsedKeys.value.map(key => ({ $not: group.getFilter(key) }))) : null;
});

function setCollapsed(key: unknown, closed: boolean) {
    const grouping = preferences?.grouping.value;
    const column = grouping?.column;
    if (!preferences || !grouping || !column?.group || !column.compare) {
        return;
    }

    const direction = grouping.direction === SortItemDirection.DESC ? -1 : 1;
    const { compare, group } = column;
    const start = values.value.findIndex(row => direction * compare(group.getKey(row), key) >= 0);
    preferences.setCollapsed(key, closed);
    props.tableObjectFetcher.setCollapsedFilter(collapsedFilter.value, { key, start: start < 0 ? values.value.length : start });
}

watchEffect(() => {
    props.tableObjectFetcher.setSort([
        {
            key: sortBy.value.id,
            order: sortDirection.value,
        },
    ], list.value ? preferences?.grouping.value : null);
    props.tableObjectFetcher.setCollapsedFilter(collapsedFilter.value);
});

const emit = defineEmits<{
    click: [value: Value];
}>();

async function openRow(value: Value) {
    if (props.route) {
        await $navigate(Routes.Object, {
            properties: getPropertiesForRoute(value),
        });
        return;
    }

    emit('click', value);
}

onMounted(() => {
    if (!canLeaveSelectionMode.value) {
        showSelection.value = true;
    }
});

useVisibilityChange(() => {
    doRefresh();
});

onBeforeUnmount(() => {
    props.tableObjectFetcher.destroy();
});

function doRefresh() {
    if (document.visibilityState === 'visible') {
        // Only refresh after 1 minute minimum
        if (STAMHOOFD.environment === 'development' || lastRefresh.value.getTime() + 1000 * 60 < new Date().getTime()) {
            refresh();
        }
    }
}

const { canFilter, pillsFilter, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders: () => props.filterBuilders, selectedUIFilter });

async function handleAction(action: TableAction<Value>, event: MouseEvent) {
    if (action.needsSelection && !action.allowAutoSelectAll && getExpectedSelectionLength() === 0) {
        return;
    }

    const el = event.currentTarget as HTMLElement;
    cancelOpeningMenu();
    const result = action.needsSelection || action.hasChildActions ? buildMenuSelection() : { selection: selection.buildSelectionObject() };
    const menuSelection = result instanceof Promise ? await result : result;
    if (!menuSelection) {
        return;
    }

    if (action.hasChildActions) {
        const bounds = el.getBoundingClientRect();
        const isOnTop = !(isIOS && isMobile.value);

        const displayedComponent = new ComponentWithProperties(TableActionsContextMenu, {
            x: bounds.left,
            y: isOnTop ? bounds.bottom : bounds.top,
            xPlacement: 'right',
            yPlacement: isOnTop ? 'bottom' : 'top',
            anchor: el,
            ...menuSelection,
            actions: action.getChildActions(),
        });
        await present(displayedComponent.setDisplayStyle('overlay'));
        return;
    }

    action.handle(menuSelection.selection)?.catch((e) => {
        // The table was closed in the meantime
        if (Request.isAbortError(e) || (e instanceof DOMException && e.name === 'AbortError')) {
            return;
        }
        reportBrowserException('browser.components.modern_table_view', e);
        console.error(e);
        Toast.fromError(e).show();
    });
}

// The filter pills above the table appear, wrap and disappear, which moves the table: measure its position again
const headerElement = ref(null) as Ref<HTMLElement | null>;
let lastHeaderHeight: number | null = null;
useResizeObserver(headerElement, (entry) => {
    const height = entry?.contentRect.height ?? null;
    if (lastHeaderHeight !== null && height !== lastHeaderHeight) {
        columnsBody.value?.remeasurePosition();
    }
    lastHeaderHeight = height;
});

function getPrevious(value: Value): Value | null {
    for (let index = 0; index < values.value.length; index++) {
        const _value = values.value[index];
        if (_value.id === value.id) {
            if (index === 0) {
                return null;
            }
            return values.value[index - 1];
        }
    }
    return null;
}

function getNext(value: Value): Value | null {
    for (let index = 0; index < values.value.length; index++) {
        const _value = values.value[index];
        if (_value.id === value.id) {
            if (index === values.value.length - 1) {
                return null;
            }
            return values.value[index + 1];
        }
    }
    return null;
}

defineExpose({
    getPrevious,
    getNext,
});

</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles' as *;

.table-view {
    --st-vertical-padding: 10px;
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;

    > main {
        overflow-y: auto;

        > .container + .table-list-body {
            // Align the padded row content with the search field.
            margin: 12px -10px 0;
        }
    }

    // When scrolling horizontally, make sure the container doesn't scroll
    > main > .container {
        position: sticky;
        left: 0;

        > h1 + p {
            padding-bottom: 15px;
        }

        // A long title gets shorter, the number of results stays on one line
        > h1 > .title-suffix {
            flex-shrink: 0;
        }
    }
}
</style>
