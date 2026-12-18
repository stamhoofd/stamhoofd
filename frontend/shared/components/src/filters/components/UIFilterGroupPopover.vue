<template>
    <STConditionList v-model:mode="mode" variant="popover" @add="add">
        <UIFilterPill
            v-for="child of group.filters"
            :key="child.id"
            :pill="getUIFilterPill(child)"
            :open="openSegment(child)"
            data-testid="condition-pill"
            @click="(segment: FilterPillSegment, event: MouseEvent) => editFilterInGroup(group, child, segment, event)"
            @remove="removeFilterFromGroup(group, child)"
        />
    </STConditionList>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { ConditionMode } from '@stamhoofd/ui/inputs/ConditionList.ts';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STConditionList from '@stamhoofd/ui/inputs/STConditionList.vue';
import { computed, onBeforeUnmount, reactive } from 'vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import type { GroupUIFilter } from '../GroupUIFilter';
import { GroupUIFilterMode } from '../GroupUIFilter';
import { cleanUpFiltersInGroup, removeFilterFromGroup } from '../GroupUIFilterEditing';
import { getUIFilterPill } from '../UIFilterPillData';
import UIFilterPill from './UIFilterPill.vue';
import { filterSheetWidth, useEditFilterInGroup } from './useEditFilterInGroup';

/**
 * The conditions of a relation or filter group as pills below each other, with one en/of for the whole group.
 * Every change applies right away.
 */
const props = withDefaults(defineProps<{
    /** A relation or filter group that is part of the filter of a table. */
    filter: GroupUIFilter;
    /** Called when the popover closes, to remove a group without conditions or replace a group with one condition. */
    closeHandler?: (() => void) | null;
}>(), {
    closeHandler: null,
});

// The same proxy as in the filter of the table, so the table and its pills follow every change
const group = reactive<object>(props.filter) as GroupUIFilter;

const mode = computed<ConditionMode>({
    get: () => group.mode === GroupUIFilterMode.Or ? 'or' : 'and',
    set: (value) => {
        group.mode = value === 'or' ? GroupUIFilterMode.Or : GroupUIFilterMode.And;
    },
});

const { presentPositionableSheet } = usePositionableSheet();
const { editFilterInGroup, openSegment } = useEditFilterInGroup();

async function add(event: MouseEvent) {
    await presentPositionableSheet(event, {
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('../UIFilterSheetRootView.vue'), { filter: group, nested: true }),
            }),
        ],
    }, { width: filterSheetWidth });
}

onBeforeUnmount(() => {
    cleanUpFiltersInGroup(group);
    props.closeHandler?.();
});
</script>
