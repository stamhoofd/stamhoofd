<template>
    <STList ref="list" class="table-list-body" data-testid="table-list" :style="layout.style" :aria-busy="rows.some(row => !row.value)">
        <template v-for="row in rows" :key="row.id">
            <STTableRow
                v-if="row.value"
                v-long-press="onLongPress"
                data-testid="table-row"
                :data-index="row.currentIndex"
                :label="$t('Open') + ' ' + name(row.value)"
                :selection-label="showSelection ? $t('Selecteer') + ' ' + name(row.value) : undefined"
                :selected="row.cachedSelectionValue" :contextual="isRowFocused(row)"
                @update:selected="toggleRow(row, $event)"
                @range="onClickRow(row, $event)"
                @click="onClickRow(row, $event)"
                @contextmenu.prevent="onRightClickRow(row, $event)"
            >
                <slot :row="row.value" />
            </STTableRow>
            <STTableRowSkeleton v-else :style="{ height: estimate + 'px', boxSizing: 'border-box' }" />
        </template>
    </STList>
</template>

<script lang="ts" setup generic="Value extends TableListable">
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTableRow from '@stamhoofd/ui/layout/STTableRow.vue';
import STTableRowSkeleton from '@stamhoofd/ui/layout/STTableRowSkeleton.vue';
import { computed, useTemplateRef } from 'vue';
import type { TableObjectFetcher } from './classes/TableObjectFetcher';
import { useTableListScroll } from './hooks/useTableListScroll';
import { type TableListable, type useTableSelection, VisibleRow } from './useTableSelection';

const props = defineProps<{
    fetcher: TableObjectFetcher<Value>;
    selection: ReturnType<typeof useTableSelection<Value>>;
    name: (row: Value) => string;
}>();
const { showSelection, getSelectionValue, isRowFocused, toggleRow, onClickRow, onRightClickRow } = props.selection;
const list = useTemplateRef<{ $el: HTMLElement }>('list');
const { layout, estimate } = useTableListScroll(list, () => props.fetcher);
const rows = computed(() => layout.value.indices.map(({ index, key }) => {
    const row = new VisibleRow<Value>();
    row.id = key;
    row.currentIndex = index;
    row.value = props.fetcher.objects[index] ?? null;
    row.cachedSelectionValue = getSelectionValue(row);
    return row;
}));

// The directive retains its mount callback when Vue reuses a row.
function onLongPress(event: TouchEvent) {
    const element = event.currentTarget as HTMLElement;
    const row = rows.value.find(r => r.currentIndex === Number(element.dataset.index));
    if (row?.value) {
        return onRightClickRow(row, event);
    }
}
</script>

<style scoped lang="scss">
.table-list-body {
    max-width: 840px;
    margin: 0 auto;
    box-sizing: border-box;
    overflow-anchor: none;
    overflow: clip;
}
</style>
