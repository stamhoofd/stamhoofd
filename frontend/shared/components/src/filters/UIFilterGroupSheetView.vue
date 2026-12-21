<template>
    <STMenu :title="title" width="wide">
        <template #list-prefix>
            <STConditionList ref="conditions" v-model:mode="mode" :label="title" :empty-hint="group.builder.isRelation ? undefined : $t('Voeg voorwaarden toe die je met en/of combineert')" @add="add">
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
import { useNavigationController, usePopup, useShow } from '@stamhoofd/browser-navigation';
import type { ConditionMode } from '@stamhoofd/ui/inputs/ConditionList.ts';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STConditionList from '@stamhoofd/ui/inputs/STConditionList.vue';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, reactive, unref, useTemplateRef, watch } from 'vue';
import UIFilterPill from './components/UIFilterPill.vue';
import { useEditFilterInGroup } from './components/useEditFilterInGroup';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterMode } from './GroupUIFilter';
import { removeEmptyFiltersInGroup, removeFilterFromGroup } from './GroupUIFilterEditing';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';
import { getUIFilterPill } from './UIFilterPillData';

/**
 * A new filter group (en/of) or relation in the compact filter sheet: its conditions as pills, the en/of choice from the second
 * condition, and + Filter. + Filter opens the filters in a second sheet on top of the group, like in the popover of a
 * group pill. In the bottom sheet of a phone, it slides to the filters and comes back here once a filter is added.
 * Every change saves the group, and a group without conditions is not saved.
 */
const props = withDefaults(defineProps<{
    /** The new filter group or relation. */
    filter: GroupUIFilter;
    /** “Filtergroep” by default, the name of a relation. */
    title?: string;
} & Pick<UIFilterSheetHandlers, 'saveHandler'>>(), {
    title: () => $t('Filtergroep'),
});

const show = useShow();
const navigationController = useNavigationController();
const conditions = useTemplateRef('conditions');

const group = reactive<object>(props.filter) as GroupUIFilter;
const { editFilterInGroup, openSegment, presentAddFilter } = useEditFilterInGroup();
const popup = usePopup();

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
    removeEmptyFiltersInGroup(group);
    props.saveHandler(group);
});

function remove(filter: UIFilter) {
    removeFilterFromGroup(group, filter);
    // The cross that had the focus is gone
    focusAdd();
}

async function add(event: MouseEvent) {
    // In a positionable sheet, not in the bottom sheet of a phone
    if (unref(popup)) {
        await presentAddFilter(group, event);
        return;
    }
    const depth = navigationController.value.components.length;
    const backToGroup = async () => {
        const navigation = navigationController.value;
        await navigation.pop({ count: navigation.components.length - depth, force: true });
    };
    await show({
        components: [
            AsyncComponent(() => import('./UIFilterSheetRootView.vue'), { filter: group, title: props.title, nested: true, appliedHandler: backToGroup }),
        ],
    });
}
</script>
