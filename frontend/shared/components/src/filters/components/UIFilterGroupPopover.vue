<template>
    <UIFilterGroupSheetView v-if="bottomSheet" :filter="group" :title="title" :save-handler="() => {}" />
    <STConditionList v-else v-model:mode="mode" variant="popover" :empty-hint="group.builder.isRelation ? undefined : $t('%aFX')" @add="(event: MouseEvent) => presentAddFilter(group, event)">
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
import type { ConditionMode } from '@stamhoofd/ui/inputs/ConditionList.ts';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STConditionList from '@stamhoofd/ui/inputs/STConditionList.vue';
import { useBottomSheet } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, reactive } from 'vue';
import type { GroupUIFilter } from '../GroupUIFilter';
import { GroupUIFilterMode } from '../GroupUIFilter';
import { removeEmptyFiltersInGroup, removeFilterFromGroup } from '../GroupUIFilterEditing';
import UIFilterGroupSheetView from '../UIFilterGroupSheetView.vue';
import { getUIFilterPill } from '../UIFilterPillData';
import UIFilterPill from './UIFilterPill.vue';
import { useEditFilterInGroup } from './useEditFilterInGroup';

/**
 * The conditions of a relation or filter group as pills below each other, with one en/of for the whole group.
 * Every change applies right away. In the bottom sheet of a phone, they show with a title, like a new relation or filter group.
 */
const props = withDefaults(defineProps<{
    /** A relation or filter group that is part of the filter of a table. */
    filter: GroupUIFilter;
    /** Called when the popover closes, to remove a group without conditions. */
    closeHandler?: (() => void) | null;
}>(), {
    closeHandler: null,
});

// The same proxy as in the filter of the table, so the table and its pills follow every change
const group = reactive<object>(props.filter) as GroupUIFilter;
const bottomSheet = useBottomSheet();
const title = group.builder.isRelation ? Formatter.capitalizeFirstLetter(group.builder.name) : undefined;

const mode = computed<ConditionMode>({
    get: () => group.mode === GroupUIFilterMode.Or ? 'or' : 'and',
    set: (value) => {
        group.mode = value === 'or' ? GroupUIFilterMode.Or : GroupUIFilterMode.And;
    },
});

const { editFilterInGroup, openSegment, presentAddFilter } = useEditFilterInGroup();

onBeforeUnmount(() => {
    removeEmptyFiltersInGroup(group);
    props.closeHandler?.();
});
</script>
