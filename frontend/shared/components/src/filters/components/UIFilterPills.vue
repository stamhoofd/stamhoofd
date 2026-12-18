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
import type { GroupUIFilter } from '../GroupUIFilter';
import { cleanUpFiltersInGroup } from '../GroupUIFilterEditing';
import type { UIFilter } from '../UIFilter';
import { getUIFilterPill } from '../UIFilterPillData';
import UIFilterPill from './UIFilterPill.vue';
import { useEditFilterInGroup } from './useEditFilterInGroup';
import { useRootFilterPills } from './useRootFilterPills';

const props = defineProps<{
    /** The root filter of a table. Its filters are combined with “and” and each get a pill. */
    filter: GroupUIFilter;
}>();

const emit = defineEmits<{
    /** The add button was clicked: open the filter editor below `event.currentTarget`. */
    add: [event: MouseEvent];
}>();

const { editFilterInGroup, openSegment, presentGroupPopover, presentModeSheet } = useEditFilterInGroup();

const { isOrGroup, pills, remove, clear } = useRootFilterPills(() => props.filter);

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
