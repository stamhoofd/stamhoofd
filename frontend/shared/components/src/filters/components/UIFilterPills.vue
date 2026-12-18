<template>
    <STFilterPillBar @add="emit('add', $event)" @clear="clear">
        <UIFilterPill
            v-for="(child, index) in pills"
            :key="child.id"
            :pill="getUIFilterPill(child)"
            :open="openSegment(child)"
            data-testid="filter-pill"
            @click="(segment: FilterPillSegment, event: MouseEvent) => edit(child, segment, event)"
            @remove="remove(index)"
        />
    </STFilterPillBar>
</template>

<script setup lang="ts">
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STFilterPillBar from '@stamhoofd/ui/inputs/STFilterPillBar.vue';
import { computed, watchEffect } from 'vue';
import type { GroupUIFilter } from '../GroupUIFilter';
import { GroupUIFilterMode } from '../GroupUIFilter';
import { cleanUpFiltersInGroup, combinesWithOr } from '../GroupUIFilterEditing';
import type { UIFilter } from '../UIFilter';
import { getUIFilterPill } from '../UIFilterPillData';
import UIFilterPill from './UIFilterPill.vue';
import { useEditFilterInGroup } from './useEditFilterInGroup';

const props = defineProps<{
    /** The root filter of a table. Its filters are combined with “and” and each get a pill. */
    filter: GroupUIFilter;
}>();

const emit = defineEmits<{
    /** The add button was clicked: open the filter editor below `event.currentTarget`. */
    add: [event: MouseEvent];
}>();

const { editFilterInGroup, openSegment, presentGroupPopover, presentModeSheet } = useEditFilterInGroup();

// A root group with "or" can't be split into pills that are combined with "and", so it is one filter group pill
const isOrGroup = computed(() => combinesWithOr(props.filter));
const pills = computed(() => isOrGroup.value ? [props.filter] : props.filter.filters);

// One filter or none shows as a normal pill, which reads as "and". Without this, filters added later would be combined with "of".
watchEffect(() => {
    if (props.filter.mode === GroupUIFilterMode.Or && props.filter.filters.length <= 1) {
        props.filter.mode = GroupUIFilterMode.And;
    }
});

function remove(index: number) {
    if (isOrGroup.value) {
        clear();
        return;
    }
    if (index === -1) {
        return;
    }
    props.filter.filters.splice(index, 1);
}

function clear() {
    props.filter.filters = [];
    props.filter.mode = GroupUIFilterMode.And;
}

async function edit(filter: UIFilter, segment: FilterPillSegment, event: MouseEvent) {
    // The filter group pill of a table with “of” edits the table itself: switching it to “en” splits it into pills
    if (isOrGroup.value) {
        if (segment === 'operator') {
            await presentModeSheet(props.filter, event, () => cleanUpFiltersInGroup(props.filter));
            return;
        }
        await presentGroupPopover(props.filter, segment, event);
        return;
    }
    await editFilterInGroup(props.filter, filter, segment, event);
}
</script>
