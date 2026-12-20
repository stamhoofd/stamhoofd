<template>
    <STMenu :title="title" width="wide" :submit-label="appliedHandler ? $t('%bt') : undefined" @submit="apply">
        <template #list-prefix>
            <STConditionList ref="conditions" v-model:mode="mode" :label="title" @add="add">
                <UIFilterPill
                    v-for="child of group.filters"
                    :key="child.id"
                    :pill="getUIFilterPill(child)"
                    :open="openSegment(child)"
                    data-testid="condition-pill"
                    @click="(segment: FilterPillSegment, event: MouseEvent) => editFilterInGroup(group, child, segment, event)"
                    @remove="remove(child)"
                />
            </STConditionList>
        </template>
    </STMenu>
</template>

<script lang="ts" setup>
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useNavigationController, useShow } from '@stamhoofd/browser-navigation';
import type { ConditionMode } from '@stamhoofd/ui/inputs/ConditionList.ts';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STConditionList from '@stamhoofd/ui/inputs/STConditionList.vue';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, reactive, useTemplateRef, watch } from 'vue';
import UIFilterPill from './components/UIFilterPill.vue';
import { useEditFilterInGroup } from './components/useEditFilterInGroup';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterMode } from './GroupUIFilter';
import { cleanUpFiltersInGroup, removeFilterFromGroup } from './GroupUIFilterEditing';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';
import { getUIFilterPill } from './UIFilterPillData';

/**
 * A new filter group (en/of) in the compact filter sheet: its conditions as pills, the en/of choice from the second
 * condition, and + Filter, which slides to the filters and comes back here after Toepassen. Every change saves the
 * group, and a group without conditions is not saved.
 */
const props = defineProps<{
    /** The new filter group. */
    filter: GroupUIFilter;
} & UIFilterSheetHandlers>();

const show = useShow();
const navigationController = useNavigationController();
const title = $t('Filtergroep');
const conditions = useTemplateRef('conditions');

const group = reactive<object>(props.filter) as GroupUIFilter;
const { editFilterInGroup, openSegment } = useEditFilterInGroup();

const mode = computed<ConditionMode>({
    get: () => group.mode === GroupUIFilterMode.Or ? 'or' : 'and',
    set: (value) => {
        group.mode = value === 'or' ? GroupUIFilterMode.Or : GroupUIFilterMode.And;
    },
});

watch(group, () => props.saveHandler(group), { deep: true });

// The add button has the focus, so Enter adds a filter and Escape goes back
function focusAdd() {
    nextTick(() => conditions.value?.focusAdd({ preventScroll: true })).catch(console.error);
}
onMounted(focusAdd);
onActivated(focusAdd);

onBeforeUnmount(() => {
    cleanUpFiltersInGroup(group);
    props.saveHandler(group);
    props.closeHandler?.();
});

function remove(filter: UIFilter) {
    removeFilterFromGroup(group, filter);
    // The cross that had the focus is gone
    focusAdd();
}

async function add() {
    const depth = navigationController.value.components.length;
    const backToGroup = async () => {
        const navigation = navigationController.value;
        await navigation.pop({ count: navigation.components.length - depth, force: true });
    };
    await show({
        components: [
            AsyncComponent(() => import('./UIFilterSheetRootView.vue'), { filter: group, title, nested: true, appliedHandler: backToGroup }),
        ],
    });
}

async function apply() {
    await props.appliedHandler?.();
}
</script>
