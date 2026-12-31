<template>
    <div ref="scroller" class="st-status-grid" :class="{ 'scrolled-x': scrolledX, 'scrolled-y': scrolledY }" :style="{ '--name-text-width': nameTextWidth }" :role="isInteractive ? 'grid' : 'table'" :aria-rowcount="rows.length + 1" :aria-colcount="columns.length + 1" @scroll.passive="onScroll" @pointerover="onHover" @pointerleave="hideTooltip" @click="onClick" @keydown="onKeydown" @focusout="hideTooltip">
        <div class="header" role="row" :style="{ minWidth: totalWidth }">
            <span class="name" role="columnheader" :aria-label="rowsLabel">
                <span ref="names" v-memo="[rows]" class="all-names" aria-hidden="true">
                    <template v-for="row of rows" :key="row.id">
                        <span class="name-title">{{ row.title }}</span>
                        <span class="name-description">{{ row.description }}</span>
                    </template>
                </span>
            </span>
            <span class="spacer" :style="{ width: firstColumn * columnWidth + 'px' }" />
            <span v-for="(column, index) of visibleColumns" :key="column.id" class="column" role="columnheader" :aria-colindex="firstColumn + index + 2" :aria-label="column.tooltip" :data-column="firstColumn + index">
                <span class="column-title">{{ column.title }}</span>
                <span class="column-description">{{ column.description }}</span>
            </span>
        </div>
        <div :style="{ height: firstRow * rowHeight + 'px' }" />
        <div v-for="(row, rowIndex) of visibleRows" :key="row.id" v-memo="[row, firstColumn, visibleColumns, totalWidth]" class="row" role="row" :aria-rowindex="firstRow + rowIndex + 2" :style="{ minWidth: totalWidth }">
            <span class="name" role="rowheader">
                <component :is="rowsSelectable ? 'button' : 'span'" class="name-content" :type="rowsSelectable ? 'button' : undefined" @click="rowsSelectable && $emit('selectRow', row)">
                    <span class="left">
                        <slot name="left" :row="row" />
                    </span>
                    <span class="name-text">
                        <span class="name-title" :title="row.title">{{ row.title }}</span>
                        <span class="name-description" :title="row.description">{{ row.description }}</span>
                    </span>
                </component>
            </span>
            <span class="spacer" :style="{ width: firstColumn * columnWidth + 'px' }" />
            <span v-for="(column, index) of visibleColumns" :key="column.id" class="cell" :class="{ selectable: column.isSelectable && getStatus(row, column) }" :role="isInteractive ? 'gridcell' : 'cell'" tabindex="-1" :aria-colindex="firstColumn + index + 2" :data-row="row.id" :data-column="firstColumn + index">
                <STStatusIcon v-if="getStatus(row, column)" size="medium" v-bind="getStatus(row, column)!" />
            </span>
        </div>
        <div :style="{ height: (rows.length - firstRow - visibleRows.length) * rowHeight + 'px' }" />
        <span v-if="loading" class="loading" :style="{ left: `calc(var(--name-width) + ${columns.length * columnWidth}px)` }">
            <STSpinner />
        </span>
        <Teleport to="body">
            <STTooltip v-if="tooltip" :key="tooltip.key" :label="tooltip.label" :x="tooltip.x" :y="tooltip.y" :anchor-height="tooltip.height" />
        </Teleport>
    </div>
</template>

<script setup lang="ts" generic="Row extends { id: string; title: string; description?: string }, Column extends { id: string; title: string; description?: string; tooltip: string; isSelectable?: boolean }">
import STSpinner from '#feedback/STSpinner.vue';
import { useElementSize } from '#hooks/useElementSize.ts';
import STTooltip from '#overlays/STTooltip.vue';
import type { StatusVariant } from '#typography/StatusVariant.ts';
import STStatusIcon from '#typography/STStatusIcon.vue';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';

/**
 * One status per row and column, such as who was present when. Scrolls in both directions below a fixed header and next to
 * fixed names, so give it a height, for example in an STView with `fill`. Only draws the rows and columns in view.
 * With a keyboard, the arrow keys move from a name (`rowsSelectable`) to the statuses, and Enter selects one.
 */
const props = defineProps<{
    rows: Row[];
    columns: Column[];
    /** The status of one row in one column. Null leaves the cell empty. Pass new columns when a status changes. */
    getStatus: (row: Row, column: Column) => { icon: string; variant: StatusVariant; label: string } | null;
    /** Translated name of the column with the names, for screen readers: the corner stays empty. */
    rowsLabel: string;
    /** The names are buttons that emit `selectRow`. */
    rowsSelectable?: boolean;
    /** There are more columns: shows a spinner after the last one. */
    loading?: boolean;
}>();

const emit = defineEmits<{
    /** The last columns are almost in view: load more. */
    reachEnd: [];
    /** Someone clicked a status in a column with `isSelectable`. Open a menu at the element. */
    select: [row: Row, column: Column, element: HTMLElement];
    selectRow: [row: Row];
}>();

// Fixed sizes, so only what is in view has to be drawn without measuring anything
const rowHeight = 44;
const columnWidth = 44;
/** Rows and columns outside the view that are drawn too, in steps, so scrolling a little draws nothing. */
const step = 6;

const scroller = useTemplateRef<HTMLElement>('scroller');
const { width, height } = useElementSize(scroller);
const names = useTemplateRef<HTMLElement>('names');
const { width: namesWidth } = useElementSize(names);
/** As wide as the longest name, also of the rows that are not drawn: the column keeps its width while scrolling. */
const nameTextWidth = computed(() => {
    const maximum = Math.min(200, width.value * 0.42 - 60);
    return Math.ceil(Math.max(40, Math.min(namesWidth.value, maximum))) + 'px';
});
const firstVisibleRow = ref(0);
const firstVisibleColumn = ref(0);
const scrolledX = ref(false);
const scrolledY = ref(false);

const firstRow = computed(() => Math.max(0, Math.min(firstVisibleRow.value, props.rows.length) - step));
const firstColumn = computed(() => Math.max(0, Math.min(firstVisibleColumn.value, props.columns.length) - step));
const visibleRows = computed(() => props.rows.slice(firstRow.value, firstVisibleRow.value + Math.ceil(height.value / rowHeight) + step * 2));
const visibleColumns = computed(() => props.columns.slice(firstColumn.value, firstVisibleColumn.value + Math.ceil(width.value / columnWidth) + step * 2));
/** Screen readers only pass on the arrow keys in a grid. */
const isInteractive = computed(() => props.rowsSelectable || props.columns.some(column => column.isSelectable));
const totalWidth = computed(() => `calc(var(--name-width) + ${props.columns.length * columnWidth}px + ${props.loading ? 80 : 0}px + var(--grid-padding))`);

let frame: number | null = null;
function onScroll() {
    hideTooltip();
    frame ??= requestAnimationFrame(update);
}

function update() {
    frame = null;
    const element = scroller.value;
    if (!element) {
        return;
    }
    firstVisibleRow.value = Math.floor(element.scrollTop / rowHeight / step) * step;
    firstVisibleColumn.value = Math.floor(element.scrollLeft / columnWidth / step) * step;
    scrolledX.value = element.scrollLeft > 0;
    scrolledY.value = element.scrollTop > 0;
    if (element.scrollLeft + element.clientWidth > (props.columns.length - 12) * columnWidth) {
        emit('reachEnd');
    }
}
watch([() => props.columns.length, width], update, { flush: 'post' });

const tooltip = ref<{ key: string; label: string; x: number; y: number; height: number } | null>(null);
let hoverTimer: number | undefined;

function showTooltip(target: EventTarget | null) {
    const cell = target instanceof Element ? target.closest<HTMLElement>('[data-column]') : null;
    if (!cell || !cell.firstElementChild) {
        hideTooltip();
        return;
    }
    const { left, bottom, height } = cell.getBoundingClientRect();
    tooltip.value = { key: `${left}-${bottom}`, label: props.columns[Number(cell.dataset.column)].tooltip, x: left, y: bottom, height };
}

function onHover(event: PointerEvent) {
    if (event.pointerType !== 'mouse') {
        return;
    }
    window.clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(() => showTooltip(event.target), tooltip.value ? 0 : 150);
}

/** Without a mouse, a tap shows the tooltip of what can't be selected. */
function onClick(event: MouseEvent) {
    window.clearTimeout(hoverTimer);
    const cell = event.target instanceof Element ? event.target.closest<HTMLElement>('.selectable') : null;
    const row = props.rows.find(r => r.id === cell?.dataset.row);
    if (cell && row) {
        hideTooltip();
        emit('select', row, props.columns[Number(cell.dataset.column)], cell);
        return;
    }
    showTooltip(event.target);
}

const directions: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

function onKeydown(event: KeyboardEvent) {
    const current = event.target instanceof Element ? event.target.closest<HTMLElement>('.name-content, .cell') : null;
    if (!current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }
    if (current.matches('.cell') && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        current.click();
        return;
    }
    const direction = directions[event.key];
    if (!direction) {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const row = current.closest('.row')!;
    const nextRow = direction[0] === 0 ? row : direction[0] < 0 ? getDrawnRow(row, 'previousElementSibling') : getDrawnRow(row, 'nextElementSibling');
    const index = getFocusable(row).indexOf(current) + direction[1];
    if (index === 0 && direction[1] < 0 && firstColumn.value > 0) {
        // The columns before this one are not drawn yet
        return;
    }
    if (nextRow) {
        getFocusable(nextRow)[index]?.focus();
    }
}

function getDrawnRow(row: Element, key: 'previousElementSibling' | 'nextElementSibling') {
    const sibling = row[key];
    return sibling?.matches('.row') ? sibling : null;
}

function getFocusable(row: Element) {
    return [...row.querySelectorAll<HTMLElement>('.name-content, .cell')];
}

function hideTooltip() {
    window.clearTimeout(hoverTimer);
    tooltip.value = null;
}

/** On a touch screen, nothing else tells that the user continues somewhere else: a filter for example. */
function onDocumentPointerDown(event: PointerEvent) {
    if (!scroller.value?.contains(event.target as Node)) {
        hideTooltip();
    }
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown, { capture: true }));

onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onDocumentPointerDown, { capture: true });
    window.clearTimeout(hoverTimer);
    if (frame !== null) {
        cancelAnimationFrame(frame);
    }
});
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-status-grid {
    // Picture, text and the space around them
    --name-width: calc(var(--grid-padding) + 36px + var(--name-text-width) + 14px);
    --grid-padding: var(--st-status-grid-padding, 0px);

    position: relative;
    overflow: auto;
    overscroll-behavior: contain;
    // What gets the focus is never below the names or the header
    scroll-padding: 44px 44px 44px var(--name-width);
    padding-bottom: max(15px, var(--st-safe-area-bottom, 0px));
    box-sizing: border-box;
    background: var(--color-current-background, #{$color-background});
}

.header, .row {
    display: flex;
    box-sizing: border-box;
    width: 100%;
    height: 44px;
    border-bottom: $border-width-thin solid $color-border-lighter;
}

.header {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--color-current-background, #{$color-background});
    border-bottom-color: transparent;

    // The rows disappear below the header
    &::after {
        content: '';
        position: absolute;
        top: 100%;
        right: 0;
        left: 0;
        height: 10px;
        background: linear-gradient(to bottom, $color-shadow, transparent);
        opacity: 0;
        transition: opacity 0.15s;
        pointer-events: none;
    }

    .scrolled-y &::after {
        opacity: 1;
    }
}

.name {
    position: sticky;
    left: 0;
    z-index: 1;
    flex: none;
    box-sizing: border-box;
    width: var(--name-width);
    background: var(--color-current-background, #{$color-background});

    // The columns disappear below the names. Also over the line below the row, so the shadow has no gaps.
    &::after {
        content: '';
        position: absolute;
        top: 0;
        bottom: -1px;
        left: 100%;
        width: 10px;
        background: linear-gradient(to right, $color-shadow, transparent);
        opacity: 0;
        transition: opacity 0.15s;
        pointer-events: none;
    }

    .scrolled-x &::after {
        opacity: 1;
    }
}

.left {
    flex: none;
    width: 36px;
}

.name-text {
    display: flex;
    flex-direction: column;
    width: var(--name-text-width);

    > span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
}

.name-title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.3;
}

.name-description {
    color: $color-gray-text;
    font-size: 12px;
    font-weight: 400;
    line-height: 1.3;
}

// Only to measure the longest name
.all-names {
    position: absolute;
    top: 0;
    left: 0;
    width: max-content;
    height: 0;
    overflow: hidden;
    visibility: hidden;

    > span {
        display: block;
        white-space: nowrap;
    }
}

.spacer {
    flex: none;
}

.name-content {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding-left: var(--grid-padding);
    text-align: left;
}

button.name-content {
    cursor: pointer;
    touch-action: manipulation;

    &:active {
        opacity: 0.6;
    }

}

button.name-content, .cell {
    &:focus-visible {
        outline: 2px solid $color-primary;
        outline-offset: -2px;
    }
}

.selectable {
    cursor: pointer;
    touch-action: manipulation;

    &:active {
        opacity: 0.6;
    }
}

.column, .cell {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 44px;
}

.column-title {
    font-size: 15px;
    font-weight: 600;
    line-height: 1.2;
}

.column-description {
    color: $color-gray-text;
    font-size: 11px;
    line-height: 1.3;
    white-space: nowrap;
}

.loading {
    position: absolute;
    top: 60px;
    padding: 10px 20px;
}
</style>
