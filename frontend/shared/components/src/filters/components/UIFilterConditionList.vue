<template>
    <STConditionList v-model:mode="mode" variant="embedded" :add-label="$t('Voorwaarde')" :label="label" data-testid="condition-list" @add="add">
        <UIFilterPill
            v-for="child in root.filters"
            :key="child.id"
            :pill="getUIFilterPill(child)"
            :open="openSegment(child)"
            data-testid="condition-pill"
            @click="(segment: FilterPillSegment, event: MouseEvent) => editFilterInGroup(root, child, segment, event)"
            @remove="remove(child)"
        />
    </STConditionList>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { usePresentLoaded } from '#containers/usePresentLoaded.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import type { PushOptions } from '@stamhoofd/browser-navigation';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import type { ConditionMode } from '@stamhoofd/ui/inputs/ConditionList.ts';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STConditionList from '@stamhoofd/ui/inputs/STConditionList.vue';
import { useIsMobile } from '@stamhoofd/web-environment/WebEnvironment';
import type { Ref } from 'vue';
import { computed, ref, watch } from 'vue';
import type { GroupUIFilter, GroupUIFilterBuilder } from '../GroupUIFilter';
import { GroupUIFilterMode } from '../GroupUIFilter';
import { removeFilterFromGroup } from '../GroupUIFilterEditing';
import type { UIFilter } from '../UIFilter';
import { getUIFilterPill } from '../UIFilterPillData';
import UIFilterPill from './UIFilterPill.vue';
import { filterSheetWidth, useEditFilterInGroup } from './useEditFilterInGroup';

/**
 * A stored filter as conditions that you edit in place: one pill per condition, the en/of choice, and “+ Voorwaarde”,
 * which opens the compact filter sheet. The filter only changes when you change a condition.
 */
const model = defineModel<StamhoofdFilter | null>({ required: true });

const props = withDefaults(defineProps<{
    builder: GroupUIFilterBuilder;
    /** Accessible name of the list. */
    label?: string;
}>(), {
    label: undefined,
});

const presentLoaded = usePresentLoaded();
const { presentPositionableSheet } = usePositionableSheet();
const { editFilterInGroup, openSegment } = useEditFilterInGroup();
const isMobile = useIsMobile();

function read(filter: StamhoofdFilter | null): GroupUIFilter {
    const parsed = filter === null ? null : props.builder.fromFilter(filter);
    return (parsed ?? props.builder.create()) as GroupUIFilter;
}

// Typed as object: unwrapping the type of a filter is too deep for TypeScript
const root = ref<object>(read(model.value)) as Ref<GroupUIFilter>;

// The stored filter that the pills show. A filter that is only read is not built again, so it keeps its form.
let shown: StamhoofdFilter | null = model.value;
let isReading = false;

watch(model, (value) => {
    if (value !== shown) {
        shown = value;
        isReading = true;
        root.value = read(value);
    }
});

watch(root, () => {
    if (isReading) {
        isReading = false;
        return;
    }
    shown = root.value.filters.length ? root.value.build() : null;
    model.value = shown;
}, { deep: true });

const mode = computed<ConditionMode>({
    get: () => root.value.mode === GroupUIFilterMode.Or ? 'or' : 'and',
    set: (value) => {
        root.value.mode = value === 'or' ? GroupUIFilterMode.Or : GroupUIFilterMode.And;
    },
});

async function presentSheet(event: MouseEvent, sheet: ComponentWithProperties) {
    const options: PushOptions = {
        components: [new ComponentWithProperties(NavigationController, { root: sheet })],
    };
    if (isMobile) {
        // The bottom sheet slides up at the height of its first view, so load that view first
        await presentLoaded({ ...options, modalDisplayStyle: 'bottom-sheet' });
        return;
    }
    await presentPositionableSheet(event, options, { width: filterSheetWidth });
}

async function add(event: MouseEvent) {
    await presentSheet(event, AsyncComponent(() => import('../UIFilterSheetRootView.vue'), {
        filter: root.value,
        followMode: true,
    }));
}

function remove(filter: UIFilter) {
    removeFilterFromGroup(root.value, filter);
}
</script>
