<template>
    <STFilterPillBar @add="emit('add', $event)" @clear="clear">
        <UIFilterPill
            v-for="(child, index) in pills"
            :key="child.id"
            :pill="getUIFilterPill(child)"
            data-testid="filter-pill"
            @click="(_segment: FilterPillSegment, event: MouseEvent) => edit(child, event)"
            @remove="remove(index)"
        />
    </STFilterPillBar>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STFilterPillBar from '@stamhoofd/ui/inputs/STFilterPillBar.vue';
import { computed, watchEffect } from 'vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { GroupUIFilter, GroupUIFilterMode } from '../GroupUIFilter';
import type { UIFilter } from '../UIFilter';
import { getUIFilterPill } from '../UIFilterPillData';
import { UnknownUIFilter } from '../UnknownUIFilter';
import UIFilterPill from './UIFilterPill.vue';

const props = defineProps<{
    /** The root filter of a table. Its filters are combined with “and” and each get a pill. */
    filter: GroupUIFilter;
}>();

const emit = defineEmits<{
    /** The add button was clicked: open the filter editor below `event.currentTarget`. */
    add: [event: MouseEvent];
}>();

const { presentPositionableSheet } = usePositionableSheet();

// A root group with "or" can't be split into pills that are combined with "and", so it is one filter group pill
const isOrGroup = computed(() => props.filter.mode === GroupUIFilterMode.Or && props.filter.filters.length > 1);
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

// Until the compact filter popover exists, a pill opens the existing filter editor
async function edit(filter: UIFilter, event: MouseEvent) {
    // A filter that no builder can read can only be removed
    if (filter instanceof UnknownUIFilter) {
        return;
    }
    const root = isOrGroup.value
        // Edits the root group directly, like the filter button of the table
        ? AsyncComponent(() => import('../UIFilterEditor.vue'), { filter })
        : AsyncComponent(() => import('../UIFilterEditor.vue'), {
                filter,
                saveHandler: (edited: UIFilter) => {
                    const index = props.filter.filters.indexOf(filter);
                    if (index === -1) {
                        return;
                    }
                    const flattened = edited.flatten();
                    if (!flattened) {
                        props.filter.filters.splice(index, 1);
                        return;
                    }
                    // A group that combines its filters like the root is merged into it, so each of its filters gets a pill
                    const merge = flattened instanceof GroupUIFilter && flattened.builder === props.filter.builder && flattened.mode === props.filter.mode;
                    props.filter.filters.splice(index, 1, ...(merge ? flattened.filters : [flattened]));
                },
                deleteHandler: () => remove(props.filter.filters.indexOf(filter)),
            });

    await presentPositionableSheet(event, {
        components: [
            new ComponentWithProperties(NavigationController, { root }),
        ],
    });
}
</script>
