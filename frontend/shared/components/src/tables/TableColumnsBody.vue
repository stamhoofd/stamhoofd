<template>
    <div ref="tableElement" class="table-with-columns" :class="{ wrap: wrapColumns, 'show-checkbox': showSelection, 'show-prefix': showPrefix }">
        <div class="inner-size" :style="!wrapColumns ? { height: (totalHeight+50)+'px', width: totalRenderWidth+'px'} : {}">
            <div class="table-head" data-testid="table-head" @contextmenu.prevent="emit('headContextMenu', $event)">
                <div v-if="showSelection" class="selection-column">
                    <Checkbox v-model="isAllSelected" :indeterminate="hasSelection && !isAllSelected" />
                </div>

                <div class="columns">
                    <div v-for="(column, index) of columns" :key="column.id" :class="{isDragging: isDraggingColumn === column && isColumnDragActive && dragType === 'order'}" :data-align="column.align">
                        <button v-tooltip="column.description" type="button" @mouseup.left="toggleSort(column)" @mousedown.left="(event) => columnDragStart(event, column)" @touchstart="(event) => columnDragStart(event, column)">
                            <span>{{ column.name }}</span>

                            <span
                                v-if="sortBy === column" class="sort-arrow icon" :class="{
                                    'arrow-up-small': sortDirection === 'ASC',
                                    'arrow-down-small': sortDirection === 'DESC',
                                }"
                            />
                        </button>
                        <span v-if="index < columns.length - 1" class="drag-handle-container"><span class="drag-handle" @mousedown="(event) => handleDragStart(event, column)" @touchstart="(event) => handleDragStart(event, column)" /></span>
                        <button v-else-if="canCollapse" v-tooltip="$t(`%je`)" type="button" class="button light-gray icon collapse-left" @click="collapse" />
                    </div>
                </div>
            </div>

            <div ref="tableBody" class="table-body" :style="{ height: totalHeight+'px' }">
                <div v-for="row of visibleRows" :key="row.id" v-long-press="(e: any) => onRightClickRow(row, e)" class="table-row" data-testid="table-row" :class="{focused: isRowFocused(row) }" :style="{ transform: 'translateY('+row.y+'px)', display: row.currentIndex === null ? 'none' : '' }" @click="onClickRow(row, $event)" @contextmenu.prevent="(event) => onRightClickRow(row, event)">
                    <label v-if="showSelection" class="selection-column" @click.exact.stop>
                        <Checkbox v-if="row.value" :key="row.value.id" :model-value="row.cachedSelectionValue" @update:model-value="toggleRow(row, $event)" />
                        <Checkbox v-else :model-value="isAllSelected" />
                    </label>
                    <div v-if="showPrefix && prefixColumn" class="prefix-column" :data-style="prefixColumn.getStyleFor(row.value, true)" :data-align="prefixColumn.align">
                        <span v-if="row.value" v-text="prefixColumn.getFormattedValue(row.value)" />
                        <span v-else class="placeholder-skeleton" :style="{ width: Math.floor(row.skeletonPercentage*100) + '%'}" />
                    </div>
                    <div class="columns">
                        <div v-for="column of columns" :key="column.id" :class="{isDragging: isDraggingColumn === column && isColumnDragActive && dragType === 'order' }" :data-style="column.getStyleFor(row.value)" :data-align="column.align">
                            <span v-if="row.value" v-text="column.getFormattedValue(row.value)" />
                            <span v-else class="placeholder-skeleton" :style="{ width: Math.floor(row.skeletonPercentage*(Math.min((!wrapColumns && column.width) ? column.width : 200, column.recommendedWidth)-30))+'px'}" />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup generic="Value extends TableListable">
import { reportCaughtException } from '#errors/reportCaughtException';
import Checkbox from '#inputs/Checkbox.vue';
import type { Column } from '#tables/classes/Column.ts';
import type { TableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, AutoEncoder, BooleanDecoder, EnumDecoder, field, NumberDecoder, ObjectData, StringDecoder, VersionBox, VersionBoxDecoder } from '@stamhoofd/common-encoding';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { SortItemDirection, Version } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, watchEffect } from 'vue';
import { type TableListable, type useTableSelection, VisibleRow } from './useTableSelection';

const props = defineProps<{
    tableObjectFetcher: TableObjectFetcher<Value>;
    columnConfigurationId: string;
    prefixColumn: Column<Value, any> | null;
    selection: ReturnType<typeof useTableSelection<Value>>;
    state: {
        reactiveColumns: Column<Value, any>[];
        columns: Ref<Column<Value, any>[]>;
        showPrefix: Ref<boolean>;
        wrapColumns: Ref<boolean>;
        sortBy: Ref<Column<Value, any>>;
        sortDirection: Ref<SortItemDirection>;
        lastFilteredCount: Ref<number | null>;
        totalFilteredCount: Ref<number>;
    };
}>();

const emit = defineEmits<{ headContextMenu: [event: MouseEvent] }>();
const { reactiveColumns, columns, showPrefix, wrapColumns, sortBy, sortDirection, lastFilteredCount, totalFilteredCount } = props.state;
const { showSelection, hasSelection, isAllSelected, visibleRows, getSelectionValue, isRowFocused, toggleRow, onClickRow, onRightClickRow } = props.selection;
const values = computed(() => props.tableObjectFetcher.objects);

const MAX_SCROLLABLE_PX = 10_000_000; // safer for Firefox

class EnabledColumnConfiguration extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: NumberDecoder })
    width: number;
}

/**
  * We store this configuration in storage, so we can reuse the previous configuration every time
  */
class ColumnConfiguration extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(EnabledColumnConfiguration) })
    columns: EnabledColumnConfiguration[] = [];

    @field({ decoder: BooleanDecoder, optional: true })
    canCollapse = false;

    @field({ decoder: StringDecoder, optional: true })
    sortColumnId?: string;

    @field({ decoder: new EnumDecoder(SortItemDirection), optional: true })
    sortDirection: SortItemDirection = SortItemDirection.ASC;
}

// the provisional total items used to calculate / update the visible rows when the total filtered count was not yet available
let cachedProvisionalTotalItems: number | null = null;

// if the visible rows had been updated before the total filtered count was available, update them again if necessary
watch(() => props.tableObjectFetcher.totalFilteredCount, (totalFilteredCount: number | null) => {
    if (cachedProvisionalTotalItems === null || totalFilteredCount === null) {
        return;
    }

    // no need to update visible rows if the cached provisional total items is the same as the eventual total filtered count
    if (totalFilteredCount === cachedProvisionalTotalItems
    // if the cached total items is high, an update is not necessary because it will be updated on scroll anyways
        || cachedProvisionalTotalItems > 200
    ) {
        cachedProvisionalTotalItems = null;
        return;
    }

    console.log('Total filtered count changed after update visible rows. Updating visible rows again...');
    updateVisibleRows();
});

const isColumnDragActive = ref(false);

// Column drag helpers:
const isDraggingColumn = ref(null) as Ref<Column<any, any> | null>;
let draggingStartX = 0;
let draggingInitialWidth = 0;
let draggingInitialColumns: Column<any, any>[] = [];
const dragType = ref('width') as Ref<'width' | 'order'>;

function toggleSort(column: Column<any, any>) {
    if (isColumnDragActive.value) {
        // console.log("Ignored sort toggle due to drag")
        return;
    }
    if (column.allowSorting === false) {
        return;
    }
    if (sortBy.value === column) {
        if (sortDirection.value === SortItemDirection.ASC) {
            sortDirection.value = SortItemDirection.DESC;
        } else {
            sortDirection.value = SortItemDirection.ASC;
        }
    } else {
        sortBy.value = column;
    }
    saveColumnConfiguration();
}

function getEventX(event: any) {
    let x = 0;
    if (event.changedTouches) {
        const touches = event.changedTouches;
        for (const touch of touches) {
            x = touch.pageX;
        }
    } else {
        x = event.pageX;
    }
    return x;
}

function columnDragStart(event: MouseEvent | TouchEvent, column: Column<any, any>) {
    // Don't allow drag with right mouse or other buttons
    if ('button' in event) {
        if (event.button !== 0) {
            return;
        }
        if (event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
            // Don't allow drag with ctrl+click
            return;
        }
    }
    draggingStartX = getEventX(event);
    isDraggingColumn.value = column;
    dragType.value = 'order';
    draggingInitialColumns = columns.value.slice() as Column<any, any>[];
    isColumnDragActive.value = false;
    attachDragHandlers();
}

function handleDragStart(event: MouseEvent | TouchEvent, column: Column<any, any>) {
    // Don't allow drag with right mouse or other buttons
    if ('button' in event) {
        if (event.button !== 0) {
            return;
        }
        if (event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
            // Don't allow drag with ctrl+click
            return;
        }
    }

    draggingStartX = getEventX(event);
    isDraggingColumn.value = column;
    dragType.value = 'width';
    draggingInitialWidth = column.width ?? 0;
    isColumnDragActive.value = false;
    attachDragHandlers();
}

const horizontalPadding = ref(40);
const tableElement = ref(null) as Ref<HTMLElement | null>;
const tableBody = ref(null) as Ref<HTMLElement | null>;
const canCollapse = ref(false);

const selectionColumnWidth = computed(() => {
    return showSelection.value ? (wrapColumns.value ? 40 : 50) : 0;
});

const totalWidth = computed(() => {
    const leftPadding = horizontalPadding.value;
    const rightPadding = horizontalPadding.value;
    return selectionColumnWidth.value + columns.value.reduce((acc, col) => acc + (col.width ?? 0), 0) + leftPadding + rightPadding;
});

function updatePaddingIfNeeded() {
    if (horizontalPadding.value === 0) {
        updatePadding();
    }
}

function updatePadding() {
    if (!tableElement.value) {
        return;
    }
    const padding = getComputedStyle(tableElement.value)
        .getPropertyValue('--st-horizontal-padding');

    horizontalPadding.value = parseInt(padding);
}

function attachDragHandlers() {
    updateRecommendedWidths();

    if (isColumnDragActive.value) {
        if (tableElement.value) {
            tableElement.value.style.cursor = dragType.value === 'width' ? 'col-resize' : 'grabbing';
        }
    }
    document.addEventListener('mousemove', mouseMove, {
        passive: false,
    });
    document.addEventListener('touchmove', mouseMove, {
        passive: false,
    });

    document.addEventListener('mouseup', mouseUp, { passive: false });
    document.addEventListener('touchend', mouseUp, { passive: false });
}

function detachDragHandlers() {
    if (tableElement.value) {
        tableElement.value.style.cursor = '';
    }

    document.removeEventListener('mousemove', mouseMove);
    document.removeEventListener('touchmove', mouseMove);

    document.removeEventListener('mouseup', mouseUp);
    document.removeEventListener('touchend', mouseUp);

    saveColumnConfiguration();
}

function mouseMove(event: MouseEvent | TouchEvent) {
    if (!isDraggingColumn.value) {
        return;
    }
    const currentX = getEventX(event);
    const difference = currentX - draggingStartX;

    if (!isColumnDragActive.value) {
        if (Math.abs(difference) > 5) {
            isColumnDragActive.value = true;
            if (tableElement.value) {
                tableElement.value.style.cursor = dragType.value === 'width' ? 'col-resize' : 'grabbing';
            }
        } else {
            return;
        }
    }

    if (dragType.value === 'width') {
        const currentWidth = totalWidth.value;

        const newWidth = draggingInitialWidth + difference;
        isDraggingColumn.value.width = Math.max(newWidth, isDraggingColumn.value.minimumWidth);
        isDraggingColumn.value.renderWidth = Math.floor(isDraggingColumn.value.width);

        updateColumnWidth(isDraggingColumn.value, 'move', currentWidth);
    } else {
        // We swap columns if the startX of the column moves over the middle of a different column
        // Calculate how many columns we have moved in the X direction
        const startIndex = draggingInitialColumns.findIndex(c => c.id === isDraggingColumn.value?.id);
        let columnMoveIndex = 0;
        let remainingDifference = difference;
        while (Math.sign(remainingDifference) === Math.sign(difference)) {
            const shouldMove = (remainingDifference < 0) ? -1 : 1;
            const column = draggingInitialColumns[startIndex + shouldMove + columnMoveIndex];
            if (!column || column.width === null) {
                break;
            }
            // Move the column if they overlap at least 50%
            const neededMove = column.width / 2;
            if (Math.abs(remainingDifference) > neededMove) {
                remainingDifference -= column.width * shouldMove;
                columnMoveIndex += shouldMove;
            } else {
                break;
            }
        }

        const columns = draggingInitialColumns.slice();
        columns.splice(startIndex, 1);
        columns.splice(startIndex + columnMoveIndex, 0, isDraggingColumn.value);

        // Update indexes
        for (let i = 0; i < columns.length; i++) {
            columns[i].index = i;
        }

        // Translate moving column with mouse
        tableElement.value?.style.setProperty('--drag-x', `${remainingDifference}px`);
    }

    // Prevent scrolling (on mobile) and other stuff
    event.preventDefault();
    return false;
}

function mouseUp() {
    if (isDraggingColumn.value) {
        detachDragHandlers();
        isDraggingColumn.value = null;
    }
    isColumnDragActive.value = false;
}

onMounted(() => {
    loadColumnConfiguration().catch(reportCaughtException('browser.components.modern_table_view'));

    if (tableElement.value) {
        getScrollElement(tableElement.value).addEventListener('scroll', onScroll, { passive: true });
    }

    addListeners();
});

let listenersAdded = false;
function addListeners() {
    if (listenersAdded) {
        return;
    }
    listenersAdded = true;
    if (!wrapColumns.value) {
        window.addEventListener('resize', onResize, { passive: true });
        onResize();
    }
}

function removeListeners() {
    listenersAdded = false;
    // Better to remove event resize listener, because on resize, we don't need to rerender the table
    window.removeEventListener('resize', onResize);
}

//
onActivated(() => {
    addListeners();
});

onDeactivated(() => {
    removeListeners();
});

onBeforeUnmount(() => {
    // Remove event listeners
    if (tableElement.value) {
        getScrollElement(tableElement.value)?.removeEventListener('scroll', onScroll);
    }

    removeListeners();
});

let ticking = false;
function onScroll() {
    if (!ticking) {
        window.requestAnimationFrame(() => {
            updateVisibleRows();
            ticking = false;
        });

        ticking = true;
    }
}

function onResize() {
    console.log('Resize');
    // Force padding update
    updatePadding();

    /* if (canCollapse.value) {
        // Keep existing width
        updateCanCollapse();
    }
    else { */
    // shrink or grow width
    updateColumnWidth();
    // }
    updateVisibleRows();
}

//
async function loadColumnConfiguration() {
    try {
        const enabledBefore = columns.value;
        const json = await Storage.keyValue.getItem('column-configuration-' + props.columnConfigurationId);
        if (json !== null) {
            const parsed = new ObjectData(JSON.parse(json), { version: Version });
            const decoded = (new VersionBoxDecoder(ColumnConfiguration as Decoder<ColumnConfiguration>).decode(parsed)).data;
            let valid = true;

            for (const d of decoded.columns) {
                // Invalid config, restore to defaults.
                const v = !!reactiveColumns.find(c => c.id === d.id);
                if (!v) {
                    valid = false;
                    break;
                }
            }

            if (valid) {
                for (const col of reactiveColumns) {
                    const i = decoded.columns.findIndex(c => c.id === col.id);
                    if (i === -1) {
                        col.enabled = false;
                    } else {
                        const config = decoded.columns[i];
                        col.enabled = true;
                        col.width = config.width;
                        col.renderWidth = Math.floor(col.width);
                        col.index = i;
                    }
                }

                if (decoded.sortColumnId) {
                    const _sort = reactiveColumns.find(c => c.id === decoded.sortColumnId);
                    if (_sort && _sort.allowSorting) {
                        sortBy.value = _sort;
                        sortDirection.value = decoded.sortDirection ?? SortItemDirection.ASC;
                    }
                }
            }
        }

        if (columns.value.length === 0) {
            // Restore
            if (enabledBefore.length) {
                for (const c of enabledBefore) {
                    c.enabled = true;
                }
            } else {
                if (reactiveColumns[0]) {
                    reactiveColumns[0].enabled = true;
                }
            }
        }
        updateVisibleRows();
        updateRecommendedWidths();
        updateColumnWidth();
    } catch (error) {
        console.error(error);
    }
}

watch(columns, () => {
    updateVisibleRows();

    if (canCollapse.value) {
        // Update width of new columns, without adjusting the width of any column
        fixColumnWidths(columns.value);
        updateCanCollapse();

        if (!canCollapse.value) {
            // Redistribute
            updateColumnWidth();
        }
    } else {
        updateColumnWidth();
    }
    saveColumnConfiguration();
});

function saveColumnConfiguration() {
    const configuration = ColumnConfiguration.create({
        // We also need to saveh  te prefix column
        columns: [...columns.value, ...(showPrefix.value ? [props.prefixColumn!] : [])].map(c => EnabledColumnConfiguration.create({ id: c.id, width: c.width ?? 0 })),
        canCollapse: canCollapse.value,
        sortColumnId: sortBy.value.id,
        sortDirection: sortDirection.value,
    });

    const versionBox = new VersionBox(configuration);
    const json = JSON.stringify(versionBox.encode({ version: Version }));
    Storage.keyValue.setItem('column-configuration-' + props.columnConfigurationId, json).catch(reportCaughtException('browser.components.modern_table_view'));
}

/**
 * Loop all visible rows, and sets the recommended width of each column to the maximum width of the column.
 */
function updateRecommendedWidths() {
    // console.log("Update recommended width")
    const measureDiv = document.createElement('div');
    measureDiv.style.position = 'absolute';
    measureDiv.style.visibility = 'hidden';
    measureDiv.className = 'table-column-content-style';
    document.body.appendChild(measureDiv);

    for (const column of columns.value) {
        // skip invisible columns
        if (!column.enabled) {
            continue;
        }

        let maximum = column.minimumWidth;

        // Title
        const text = column.name;
        measureDiv.innerText = text;
        const width = measureDiv.clientWidth;
        if (width > maximum) {
            maximum = width;
        }
        let found = false;

        for (const visibleRow of visibleRows.value) {
            const value = visibleRow.value;

            if (!value) {
                continue;
            }
            found = true;

            const text = column.getFormattedValue(value);

            measureDiv.innerText = text;
            const width = measureDiv.clientWidth;
            if (width > maximum) {
                maximum = width;
            }
        }

        // Also add some padding
        if (found) {
            column.recommendedWidth = maximum + 15;
        }
    }

    document.body.removeChild(measureDiv);
}

function fixColumnWidths(columns: Column<any, any>[]) {
    // First fix columns without width and update distributeWidth accordongly, because this can change the sign whether we need to grow or shrink the other columns
    // Also update columns that are smaller than the minimumWidth
    let distributeWidth = 0;
    for (const col of columns) {
        if (col.renderWidth === null && col.width !== null) {
            col.renderWidth = Math.floor(col.width);
        }
        if (col.width === null || col.width === 0) {
            col.width = col.recommendedWidth;
            distributeWidth -= col.recommendedWidth;
            col.renderWidth = Math.floor(col.width);
        }

        if (col.width < col.minimumWidth) {
            distributeWidth -= col.minimumWidth - col.width;
            col.width = col.minimumWidth;
            col.renderWidth = Math.floor(col.width);
        }
    }
    return distributeWidth;
}
//
/**
 * Update the width of the columns by distributing the available width across the columns, except the ignored column (optional)
 */
function updateColumnWidth(afterColumn: Column<any, any> | null = null, strategy: 'grow' | 'move' = 'grow', forceWidth: number | null = null) {
    updatePaddingIfNeeded();
    // console.log("Update column width")

    if (wrapColumns.value) {
        return;
    }

    if (!tableElement.value) {
        return;
    }

    const leftPadding = horizontalPadding.value;
    const rightPadding = horizontalPadding.value;

    const availableWidth = (forceWidth ?? tableElement.value.clientWidth) - selectionColumnWidth.value - leftPadding - rightPadding;

    if (isNaN(availableWidth) || availableWidth <= 0) {
        console.warn('Available width is NaN or <= 0');
        return;
    }
    const currentWidth = columns.value.reduce((acc, col) => acc + (col.width ?? 0), 0);
    let distributeWidth = availableWidth - currentWidth;

    const affectedColumns = afterColumn ? columns.value.slice(columns.value.findIndex(c => c === afterColumn) + 1) : columns.value;

    // First fix columns without width and update distributeWidth accordongly, because this can change the sign whether we need to grow or shrink the other columns
    // Also update columns that are smaller than the minimumWidth
    distributeWidth += fixColumnWidths(affectedColumns);

    if (strategy === 'grow') {
        // Get columns with the highest priority for shrinking or growing
        // growing: the ones with a width lower than the recommendedWidth
        // shrinking: the ones with a width higher than the recommendedWidth

        const shrinking = distributeWidth < 0;

        const columnPriorities: ((col: Column<any, any>) => boolean)[] = shrinking
            ? [
                    // First, shrink all the columns that are larger than the recommendedWidth
                    c => c.width !== null && c.width > c.recommendedWidth,

                    // At last, only shrink columns larger than the minimum width
                    c => c.width !== null && c.width > c.minimumWidth,
                ]
            : [
                    // First grow all the columns that are smaller than the recommendedWidth
                    c => c.width !== null && c.width < c.minimumWidth,
                    c => c.width !== null && c.width < c.recommendedWidth,

                    // Grow only columns that have grow = true (unless none of the columns have grow = true, in which case this step is skipped automatically)
                    c => c.width !== null && c.grow === true,

                    // At last, grow any column, exept when they don't have width yet
                    c => c.width !== null,
                ];

        const columnLimits: { minimum?: (col: Column<any, any>) => number; maximum?: (col: Column<any, any>) => number }[] = shrinking
            ? [
                    { minimum: c => c.recommendedWidth },
                    { minimum: c => c.minimumWidth },
                ]
            : [
                    { maximum: c => c.minimumWidth }, // Grow to recommended size and continue to next step
                    { maximum: c => c.recommendedWidth }, // Grow to recommended size and continue to next step
                    { },
                    { },
                ];

        let columnPriorityIndex = 0;

        let columns = affectedColumns; // use same type, and don't allocate a new array because we'll override it shortly

        // console.log("Current column configuration", columns.map(c => c.name+" ("+c.renderWidth+")"))

        const updateColumns = () => {
            columns = affectedColumns.filter(c => columnPriorities[columnPriorityIndex](c));
        };
        updateColumns();

        while (distributeWidth !== 0 && (columns.length > 0 || columnPriorityIndex < columnPriorities.length - 1)) {
            if (columns.length === 0) {
                columnPriorityIndex++;

                updateColumns();
                // console.log("Moving to columnPriorityIndex", columnPriorityIndex)
                // console.log("Current column configuration", columns.map(c => c.name+" ("+c.renderWidth+")"))

                // Check loop conditions again, and if needed, jump to the next priority or start distributing
                continue;
            }

            // Always try to grow with rounded numbers, because else we'll get rounding errors
            let change = Math.round(distributeWidth / columns.length);

            if (Math.abs(change) < 1) {
                // Make sure change is never zero, or we'll have an infinite loop
                change = Math.sign(distributeWidth);
            }

            // console.log("Distributing columns ", change, "px", "of", distributeWidth, "px")

            // We'll make sure we never grow or shrink more than the distribute width

            for (const col of columns) {
                if (col.width === null) {
                    throw new Error('Impossible. Typescript type checking error');
                }

                const start = col.width;

                if ((shrinking && change < distributeWidth) || (!shrinking && change > distributeWidth)) {
                    // Prevent growing more than the distributeWidth
                    // console.log("Limited change to distributeWidth", change, distributeWidth)
                    change = distributeWidth;
                }

                col.width += change;

                // A column can never shrink more than its recommended width, or it's start width, if that was already smaller (only in case of minimum)
                const limits = columnLimits[columnPriorityIndex];

                const min = limits.minimum ? Math.min(start, limits.minimum(col)) : undefined;
                const max = limits.maximum ? Math.max(start, limits.maximum(col)) : undefined;

                if (min !== undefined && col.width <= min) {
                    // we hit the minimum width, so we need to distribute the width that we couldn't absorb
                    col.width = min;
                    // console.log("Column", col.name, "absorbed", absorbed, "of", change, "and is now at it's minimum", col.width)
                } else if (max !== undefined && col.width >= max) {
                    // we hit the minimum width, so we need to distribute the width that we couldn't absorb
                    col.width = max;
                    //
                }

                const absorbed = col.width - start;
                distributeWidth -= absorbed;
                // console.log("Column", col.name, "absorbed", absorbed, "of", change, "and is now at ", col.width)
                col.renderWidth = Math.floor(col.width);
            }

            // Update columns
            updateColumns();
        }

        // console.log("Done distributing with distributeWidth left: ", distributeWidth)
    } else {
        // shrink or grow all following columns, until the recommended width is reached (when shrinking) and jump to the next one

        for (const column of affectedColumns) {
            if (column.width === null) {
                continue;
            }

            if (distributeWidth < 0) {
                if (column.width > column.recommendedWidth) {
                    const shrinkAmount = Math.min(-distributeWidth, column.width - column.recommendedWidth);
                    column.width -= shrinkAmount;
                    column.renderWidth = Math.floor(column.width);
                    distributeWidth += shrinkAmount;

                    if (distributeWidth >= 0) {
                        break;
                    }
                }
            } else {
                column.width += distributeWidth;
                column.renderWidth = Math.floor(column.width);
                distributeWidth = 0;
                break;
            }
        }

        // Now same with minimum
        for (const column of affectedColumns) {
            if (column.width === null) {
                continue;
            }

            if (distributeWidth < 0) {
                if (column.width > column.minimumWidth) {
                    const shrinkAmount = Math.min(-distributeWidth, column.width - column.minimumWidth);
                    column.width -= shrinkAmount;
                    column.renderWidth = Math.floor(column.width);
                    distributeWidth += shrinkAmount;

                    if (distributeWidth >= 0) {
                        break;
                    }
                }
            } else {
                column.width += distributeWidth;
                column.renderWidth = Math.floor(column.width);
                distributeWidth = 0;
                break;
            }
        }

        // Ignore remaining
        if (distributeWidth !== 0) {
            // Add back to afterColumn
            if (afterColumn && afterColumn.width !== null) {
                afterColumn.width += distributeWidth;
                afterColumn.renderWidth = Math.floor(afterColumn.width);

                updateColumnWidth(null, 'grow');
            }
        }
    }

    updateCanCollapse();
}

function updateCanCollapse() {
    /* updatePaddingIfNeeded();

    if (wrapColumns.value) {
        return;
    }
    if (!tableElement.value) {
        return;
    }
    const n = canCollapse.value;
    canCollapse.value = Math.floor(totalWidth.value) > Math.floor(tableElement.value.clientWidth);

    if (n !== canCollapse.value) {
        saveColumnConfiguration();
    } */
}

function collapse() {
    updateColumnWidth(null, 'grow');
    saveColumnConfiguration();
}

const totalRenderWidth = computed(() => {
    const leftPadding = horizontalPadding.value;
    const rightPadding = horizontalPadding.value;
    return selectionColumnWidth.value + columns.value.reduce((acc, col) => acc + (col.renderWidth ?? 0), 0) + leftPadding + rightPadding;
});

const gridTemplateColumns = computed(() => {
    return columns.value.map(col => `${(col.renderWidth ?? 0)}px`).join(' ');
});

watchEffect(() => {
    if (!wrapColumns.value) {
        tableElement.value?.style.setProperty('--table-columns', gridTemplateColumns.value);
    }
});

watch(values, () => {
    console.log('Detected objects changed');
    for (const visibleRow of visibleRows.value) {
        // has this row changed and should it now display a different value? -> clear it and mark it for reuse
        if (visibleRow.currentIndex !== null && (visibleRow.currentIndex >= values.value.length || visibleRow.value !== values.value[visibleRow.currentIndex])) {
            // Mark this row to be reused
            visibleRow.value = null;
            visibleRow.currentIndex = null;
        }
    }

    // Update all rows
    updateVisibleRows();
    updateRecommendedWidths();
}, { deep: true });

function getScrollElement(element: HTMLElement): HTMLElement {
    const style = window.getComputedStyle(element);
    if (
        style.overflowY === 'scroll'
        || style.overflow === 'scroll'
        || style.overflow === 'auto'
        || style.overflowY === 'auto'
        // Windows fix
        || style.overflow === 'overlay'
        || style.overflowY === 'overlay'
    ) {
        return element;
    } else {
        if (!element.parentElement) {
            return document.documentElement;
        }
        return getScrollElement(element.parentElement);
    }
}

let cachedScrollElement: HTMLElement | null = null;
let cachedTableYPosition: number | null = 0;

function updateVisibleRows() {
    if (!tableElement.value) {
        return;
    }

    let topOffset = 0;

    const scrollElement = cachedScrollElement ?? getScrollElement(tableElement.value);
    cachedScrollElement = scrollElement;

    // innerHeight is a fix for animations, causing wrong initial bounding client rect
    if (!cachedTableYPosition || cachedTableYPosition > window.innerHeight) {
        if (!tableBody.value) {
            return;
        }

        const rect = tableBody.value.getBoundingClientRect();

        const top = rect.top;
        cachedTableYPosition = top + scrollElement.scrollTop;
    }

    // During animations, the scrollTop often jumps temporarily to a negative value
    topOffset = Math.max(0, (scrollElement.scrollTop - cachedTableYPosition));

    let totalItems: number;

    if (props.tableObjectFetcher.totalFilteredCount !== null) {
        totalItems = props.tableObjectFetcher.totalFilteredCount;
        cachedProvisionalTotalItems = null;
    } else if (lastFilteredCount.value !== null) {
        // The count of the previous search or filter, but at least the rows that already loaded for this one
        totalItems = Math.max(lastFilteredCount.value, values.value.length);
        cachedProvisionalTotalItems = totalItems;
    } else {
        totalItems = totalFilteredCount.value;
        cachedProvisionalTotalItems = null;
    }

    const extraItems = 5;

    const firstVisibleItemIndex = Math.max(0, Math.min(Math.floor(topOffset / rowHeight.value) - extraItems, totalItems - 1));

    const vh = Math.max(document.documentElement.clientHeight || 0, window.innerHeight || 0);

    const unBoundedLastVisibleItemIndex = Math.max(0, Math.floor((topOffset + vh) / rowHeight.value) + extraItems);

    const lastVisibleItemIndex = Math.min(unBoundedLastVisibleItemIndex, totalItems - 1);

    // Make all visible rows available if not visible any longer
    for (const visibleRow of visibleRows.value) {
        if (visibleRow.currentIndex === null || visibleRow.currentIndex < firstVisibleItemIndex || visibleRow.currentIndex > lastVisibleItemIndex) {
            visibleRow.value = null;
            visibleRow.currentIndex = null;
        }
    }

    for (let index = firstVisibleItemIndex; index <= lastVisibleItemIndex; index++) {
        // Is this already visible?
        let visibleRow = visibleRows.value.find(r => r.currentIndex === index);
        if (visibleRow) {
            // Nothing to do, it's already visible
            visibleRow.y = index * rowHeight.value;
            continue;
        }

        visibleRow = visibleRows.value.find(r => r.currentIndex === null);

        if (!visibleRow) {
            visibleRow = new VisibleRow<Value>();
            visibleRows.value.push(visibleRow);
        }

        const value = values.value[index] ?? null;

        visibleRow.value = value;
        visibleRow.y = index * rowHeight.value;
        visibleRow.currentIndex = index;
        visibleRow.cachedSelectionValue = getSelectionValue(visibleRow);
    }

    // console.log("Rendered rows: "+visibleRows.value.length)
    props.tableObjectFetcher.setVisible(firstVisibleItemIndex, unBoundedLastVisibleItemIndex);
}

const rowHeight = computed(() => {
    if (wrapColumns.value) {
        const padding = 15;
        const firstColumnHeight = 16;
        const otherColumnsHeight = 14;
        const borderHeight = 2;
        const margin = 6;
        return padding * 2 + firstColumnHeight + ((otherColumnsHeight + margin) * Math.max(columns.value.length - 1, 0)) + borderHeight;
    }
    return 50;
});

watchEffect(() => {
    tableElement.value?.style.setProperty('--table-row-height', `${rowHeight.value}px`);
});

const totalHeight = computed(() => {
    return Math.min(MAX_SCROLLABLE_PX, rowHeight.value * totalFilteredCount.value);
});

defineExpose({ saveColumnConfiguration });
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '@stamhoofd/scss/base/text-styles' as *;

.table-column-content-style {
    font-size: 13px;
}

.column-style {
    font-size: 14px;

    &[data-style="gray"] {
        color: $color-gray-5;
    }

    &[data-style="negative"] {
        color: $color-error;
    }

    &[data-style="success"], &[data-style="error"], &[data-style="info"], &[data-style="warn"], &[data-style="secundary"], &[data-style="tertiary"], &[data-style="tag-gray"] {
        > span {
            display: inline-block;
            letter-spacing: normal;
            font-size: 13px;
            font-weight: $font-weight-semibold;
            padding: 6px 8px;
            border-radius: $border-radius;

            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 100%;
            box-sizing: border-box;
        }

    }

    &[data-style="success"] > span {
        background: $color-success-background;
        color: $color-success-dark;
    }

    &[data-style="error"] > span {
        background: $color-error-background;
        color: $color-error-dark;
    }

    &[data-style="info"] > span {
        background: $color-primary-background;
        color: $color-primary;

        @media (prefers-color-scheme: dark) {
            color: $color-primary-dark;
        }
    }

    &[data-style="warn"] > span {
        color: $color-warning-dark;
        background: $color-warning-background;
    }

    &[data-style="secundary"] > span {
        color: $color-secundary-dark;
        background: $color-secundary-background;
    }

    &[data-style="tertiary"] > span {
        color: $color-tertiary-dark;
        background: $color-tertiary-background;
    }

    &[data-style="tag-gray"] > span {
        color: $color-gray-1;
        background: $color-background-shade;
    }

    &[data-style="code"] > span {
        font-family: monospace;
        font-size: 12px;
    }
}

.table-with-columns {
    margin: 0 calc(-1 * var(--st-horizontal-padding, 40px));
    margin-bottom: calc(-1 * var(--st-vertical-padding, 40px));
    padding-bottom: var(--st-vertical-padding, 40px);

    .inner-size {
        // This container determines the horizontal width and height.
        // And this should always be fixed for efficient layout calculations.
        // Why required? For the horizontal + vertical scrolling to work properly.

        contain: layout;
        // position: absolute;
        // width: 150%;
        // height: 100%;

        @supports not (contain: layout) {
            transform: translate3d(0, 0, 0);
        }

        // If the total width of all the columns is smaller than the total width, still force the table
        // to be 100% width
        min-width: 100%;
    }

    &.scroll {
        overflow: auto;
        flex-grow: 1;
        position: relative;
        z-index: 101;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;

        .inner-size {
            // Should be absolute because the size of the parent should not be affected by the size
            // of the child.
            position: absolute;
        }
    }

    .table-body {
        contain: layout;
        position: relative;
        overflow: hidden;
        width: 100%;

        @supports not (contain: layout) {
            transform: translate3d(0, 0, 0);
        }
    }

    .table-row, .table-head {
        width: 100%;
        overflow: hidden;
        position: relative;
        box-sizing: border-box;

        padding-left: var(--st-horizontal-padding, 40px);

        .selection-column {
            position: absolute;
            box-sizing: border-box;
            height: 100%;
            top: 0;
            display: flex;
            flex-wrap: nowrap;
            justify-content: flex-start;
            align-items: center;
            padding-bottom: 2px;
            width: var(--selection-column-width, 50px);
        }

        .prefix-column {
            position: absolute;
            box-sizing: border-box;
            height: 100%;
            top: 0;
            display: flex;
            flex-wrap: nowrap;
            justify-content: flex-start;
            align-items: flex-start;
            padding-top: 15px;
            width: 50px;

            transition: transform 0.2s;

            @extend .column-style;

        }

        .columns {
            box-sizing: border-box;
            width: 100%;
            height: 100%;
            transform: translateX(0);
            transition: transform 0.2s;

        }
    }

    &.show-prefix {
        .table-row, .table-head {
            .columns {
                width: calc(100% - 50px);
                transform: translateX(50px);
            }
        }
    }

    &.show-checkbox {
        .table-row, .table-head {
            .prefix-column {
                transform: translateX(var(--selection-column-width, 50px));
            }

            .columns {
                width: calc(100% - var(--selection-column-width, 50px));
                transform: translateX(var(--selection-column-width, 50px));
            }
        }
    }

    &.show-checkbox.show-prefix {
        .table-row, .table-head {
            .columns {
                width: calc(100% - 50px - var(--selection-column-width, 50px));
                transform: translateX(calc(50px + var(--selection-column-width, 50px)));
            }
        }
    }

    &:not(.wrap) {
        padding-top: 20px;

        .table-head, .table-row {
            --selection-column-width: 50px;
            .columns {
                display: grid;
                grid-template-columns: var(--table-columns, repeat(auto-fit, minmax(0, 1fr)));
                align-items: center;
            }
        }

        .table-row {
            .columns {
                > div {
                    padding-right: 15px;

                    // Give numbers equal width
                    font-variant-numeric: tabular-nums;

                    &.isDragging {
                        opacity: 0.5;
                    }

                    @extend .column-style;

                    &:last-child {
                        padding-right: 0;
                    }

                    transition: transform 0.2s, opacity 0.2s;

                    &.isDragging {
                        transform: translateX(var(--drag-x, 0px));
                        opacity: 0.5;

                        // Don't animate transform during drags
                        transition: opacity 0.2s;
                    }
                }
            }
        }
    }

    &.wrap {
        padding-top: 10px;

        .table-head {
            display: none;
        }

        .table-row {
            --selection-column-width: 40px;

            .columns {
                padding: 15px 0;
                display: block;

                > div {
                    font-size: 14px;
                    height: 14px;
                    line-height: 14px;
                    color: $color-gray-text;
                    box-sizing: content-box;

                    padding-top: 6px;

                    &:first-child {
                        font-size: 16px;
                        height: 16px;
                        line-height: 16px;
                        font-weight: $font-weight-medium;
                        color: $color-dark;
                    }

                    &:first-child {
                        padding-top: 0;
                    }

                    &:empty {
                        display: none;
                    }
                }

            }
        }
    }

    .table-head {
        height: 50px;
        border-bottom: $border-width-thin solid $color-border;
        margin-bottom: calc(-1 * #{$border-width-thin});
        position: sticky;
        top: 0px;
        z-index: 100;
        background: var(--color-current-background, #{$color-background} );
        padding-top: 0px;

        .columns > div {
            @extend %style-table-head;

            user-select: none;

            display: flex;
            flex-direction: row;
            align-items: center;
            padding-right: 10px;

            > button:first-child {
                flex-grow: 1;
                flex-shrink: 1;

                display: flex;
                flex-direction: row;
                align-items: center;
                min-width: 0;
                height: 40px;

                // This is the clickable part
                cursor: pointer;
                touch-action: manipulation;
                -webkit-tap-highlight-color: rgba(0, 0, 0, 0);

                // For drags
                transition: transform 0.2s, opacity 0.2s;

                &:active {
                    opacity: 0.6;
                }
            }

            &.isDragging {

                // During drag, we move all, except the column drag indicator
                > button:first-child {
                    transform: translateX(var(--drag-x, 0px));
                    opacity: 0.5;
                    cursor: grabbing;

                    // Don't animate transform during drags
                    transition: opacity 0.2s;

                    &:active {
                        opacity: 0.5;
                    }
                }
            }

            span:first-child {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            span {
                vertical-align: middle;
                min-width: 0;
            }

            .icon {
                flex-shrink: 0;
                margin-right: -8px;
            }

            .drag-handle-container {
                width: $border-width-thin;
                height: 20px;
                display: inline-block;
                position: relative;
                padding-left: 10px;
                flex-shrink: 0;

                &:before {
                    content: '';
                    position: absolute;
                    top: 0;
                    left: 10px;
                    width: $border-width-thin;
                    height: 20px;
                    background: $color-border;
                    border-radius: $border-width-thin;
                }

                // The drag area
                .drag-handle {
                    content: '';
                    position: absolute;
                    top: -10px;
                    left: 9px;
                    bottom: -20px;
                    right: -1px;
                    cursor: col-resize;
                    touch-action: pan-x;
                    z-index: 1;
                    background: rgb(0, 89, 255);
                    opacity: 0;
                    transition: opacity 0.2s;
                    border-radius: 2px;

                    &:hover {
                        opacity: 1;
                        transition: opacity 0.2s 0.6s;
                    }

                    @media (pointer: coarse) {
                        left: 0px;
                        right: -20px;

                        &:hover {
                            opacity: 0;
                        }
                    }

                    &.reached-minimum {
                        cursor: e-resize;
                    }

                    &:active {
                         opacity: 1;
                        transition: opacity 0.1s 0s;
                    }
                }
            }

            &:last-child {
                padding-right: 0;
            }
        }
    }

    .table-row {
        contain: layout;
        position: absolute;

        will-change: transform;
        height: var(--table-row-height, 50px);

        .columns {
            border-top: $border-width-thin solid $color-border-lighter;

            > div {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                // will-change width makes column resizing a bit smoother on Safari (is more laggy in Safari)
                will-change: contents, width;
            }
        }

        .placeholder-skeleton {
            @extend %style-placeholder-skeleton;
            width: 10px;
        }

        will-change: transform, background-color;
        transition: background-color 0.15s;
        cursor: pointer;
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
        user-select: none;

        @media (hover: hover) {
            &:hover {
                background-color: var(--color-current-background-shade, #{$color-background-shade});

                &.focused {
                    background-color: $color-primary-light;
                }
            }
        }

        &:active {
            background-color: var(--color-current-background-shade-darker, #{$color-background-shade-darker});
        }

        &.focused {
            background-color: $color-primary-light;

            &:after {
                content: '';
                position: absolute;
                top: 0px;
                right: 0;
                bottom: 0;
                width: 2px;
                background-color: $color-primary;
                z-index: 5;
            }

            &:before {
                content: '';
                position: absolute;
                top: 0px;
                left: 0;
                bottom: 0;
                width: 2px;
                background-color: $color-primary;
                z-index: 5;
            }
        }
    }
}
</style>
