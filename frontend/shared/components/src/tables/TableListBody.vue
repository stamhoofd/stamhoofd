<template>
    <STList ref="list" class="table-list-body" data-testid="table-list" :style="layout.style" :aria-busy="isReplacingRows || rows.some(row => !row.header && !row.value)">
        <template v-for="row in rows" :key="row.id">
            <div v-if="row.header" :key="collapsedKeys ? row.itemId : row.id" :style="{ paddingBottom: row.header.gap + 'px' }" :data-scroll-index="row.scrollIndex">
                <STTableGroupHeader
                    v-bind="row.header.props"
                    :count="row.count"
                    :expanded="collapsedKeys ? !collapsedKeys.includes(row.header.groupKey) : null"
                    @update:expanded="toggleGroup(row.itemId, row.header.groupKey, $event)"
                />
            </div>
            <STTableRow
                v-else-if="row.value"
                :data-scroll-index="row.scrollIndex"
                v-blur-on-reuse="row.value.id"
                v-long-press="onLongPress"
                data-testid="table-row"
                :data-index="row.currentIndex ?? undefined"
                :label="(selectsOnClick ? (row.cachedSelectionValue ? $t('%12A') : $t('%jc')) : $t('%1Nw')) + ' ' + name(row.value)"
                :selection-label="showSelection ? $t('%jc') + ' ' + name(row.value) : undefined"
                :selected="row.cachedSelectionValue" :contextual="isRowFocused(row)"
                @update:selected="toggleRow(row, $event)"
                @range="onClickRow(row, $event)"
                @click="onClickRow(row, $event)"
                @contextmenu.prevent="onRightClickRow(row, $event)"
            >
                <template v-if="$slots.left" #left>
                    <slot name="left" :row="row.value" />
                </template>
                <slot :row="row.value" />
            </STTableRow>
            <STTableRowSkeleton v-else :selectable="showSelection" :thumbnail="thumbnail" :details="compact ? 1 : 2" :style="{ height: estimate + 'px', boxSizing: 'border-box' }" />
        </template>
    </STList>
</template>

<script lang="ts" setup generic="Value extends TableListable">
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTableGroupHeader from '@stamhoofd/ui/layout/STTableGroupHeader.vue';
import STTableRow from '@stamhoofd/ui/layout/STTableRow.vue';
import STTableRowSkeleton from '@stamhoofd/ui/layout/STTableRowSkeleton.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, type ObjectDirective, useTemplateRef } from 'vue';
import type { TableObjectFetcher } from './classes/TableObjectFetcher';
import { useTableListScroll } from './hooks/useTableListScroll';
import type { TableGrouping } from './hooks/useTableViewPreferences';
import type { TableListable, useTableSelection, VisibleRow } from './useTableSelection';

const props = defineProps<{
    fetcher: TableObjectFetcher<Value>;
    grouping?: TableGrouping<Value> | null;
    collapsedKeys?: readonly unknown[];
    selection: ReturnType<typeof useTableSelection<Value>>;
    name: (row: Value) => string;
    /** The shape of #left, for the rows that are still loading. */
    thumbnail?: 'square' | 'circle';
    /** The rows are mostly a title and one line, so the loading ones are lower too. */
    compact?: boolean;
}>();
const { showSelection, selectsOnClick, getSelectionValue, isRowFocused, toggleRow, onClickRow, onRightClickRow } = props.selection;
const list = useTemplateRef<{ $el: HTMLElement }>('list');
const emit = defineEmits<{ collapse: [key: unknown, closed: boolean] }>();
const estimate = props.compact ? 60 : 100;
const { layout, groupCounts, anchorGroup } = useTableListScroll(list, () => props.fetcher, () => props.grouping, () => props.collapsedKeys, estimate);

function toggleGroup(id: string, key: unknown, expanded: boolean | null) {
    anchorGroup(id);
    emit('collapse', key, !expanded);
}

const isReplacingRows = computed(() => !!props.fetcher.pendingGroup && !props.fetcher.errorState);

const rows = computed(() => layout.value.indices.map(({ index, key, item }) => {
    if (item.header) {
        const count = groupCounts.get(item.header.groupKey);
        return {
            id: key, itemId: item.id, scrollIndex: index, header: item.header, value: null, currentIndex: null,
            count: typeof count === 'number' ? Formatter.integer(count) : count,
        };
    }
    const row: VisibleRow<Value> = {
        id: key,
        // A previous row gets another index when the new page loads, so it can't start or end a Shift range.
        currentIndex: item.previous ? null : item.objectIndex,
        value: props.fetcher.objects[item.objectIndex] ?? item.previous ?? null,
        cachedSelectionValue: false,
        y: 0,
        skeletonPercentage: 1,
    };
    row.cachedSelectionValue = getSelectionValue(row);
    return { ...row, scrollIndex: index, header: null };
}));

const vBlurOnReuse: ObjectDirective<HTMLElement, string> = {
    beforeUpdate(element, { value, oldValue }) {
        if (value !== oldValue) {
            const active = element.ownerDocument.activeElement;
            if (active instanceof HTMLElement && element.contains(active)) {
                active.blur();
            }
        }
    },
};

// The directive retains its mount callback when Vue reuses a row.
function onLongPress(event: MouseEvent) {
    const element = event.currentTarget as HTMLElement;
    const row = rows.value.find(r => r.scrollIndex === Number(element.dataset.scrollIndex));
    if (row && !row.header && row.value) {
        return onRightClickRow(row, event);
    }
}
</script>

<style scoped lang="scss">
.table-list-body {
    margin: 0;
    box-sizing: border-box;
    overflow-anchor: none;
    overflow: clip;
}
</style>
