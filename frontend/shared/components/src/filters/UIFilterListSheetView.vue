<template>
    <!-- Swiping the sheet away or tapping next to it closes it, so no close button -->
    <STView :title="title" disable-dismiss>
        <template #title>
            <STTitle :level="2" size="large">
                {{ title }}
                <template v-if="pills.length" #actions>
                    <STButton variant="text" @click="clear">
                        {{ $t('%fE') }}
                    </STButton>
                </template>
            </STTitle>
        </template>

        <STConditionList variant="list" :label="title" @add="add">
            <UIFilterPill
                v-for="(child, index) in pills"
                :key="child.id"
                :pill="getUIFilterPill(child)"
                :open="openSegment(child)"
                data-testid="filter-pill"
                @click="(segment: FilterPillSegment, event: MouseEvent) => edit(child, segment, event)"
                @remove="remove(index)"
            />
        </STConditionList>
    </STView>
</template>

<script lang="ts" setup>
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useNavigationController, useShow } from '@stamhoofd/browser-navigation';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import STConditionList from '@stamhoofd/ui/inputs/STConditionList.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import UIFilterPill from './components/UIFilterPill.vue';
import { useEditFilterInGroup } from './components/useEditFilterInGroup';
import { useRootFilterPills } from './components/useRootFilterPills';
import { GroupUIFilter } from './GroupUIFilter';
import { cleanUpFiltersInGroup, removeFilterFromGroup, replaceFilterInGroup } from './GroupUIFilterEditing';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';
import { getUIFilterPill } from './UIFilterPillData';
import { UnknownUIFilter } from './UnknownUIFilter';

/**
 * The active filters of a list without filter pills, such as a table on a phone (in a bottom sheet) or a list with
 * only a filter button (see useFilterListSheet). A pill opens the editor of its filter, + Filter the list of filters.
 * Both come back here after Toepassen.
 */
const props = defineProps<{
    /** The root filter of a list. Its filters are combined with “and” and each get a pill. */
    filter: GroupUIFilter;
}>();

const show = useShow();
const navigationController = useNavigationController();
const title = $t('Filters');

const { isOrGroup, pills, remove, clear } = useRootFilterPills(() => props.filter);
const { editFilterInGroup, openSegment, presentGroupPopover, presentModeSheet } = useEditFilterInGroup();

async function backToFilters() {
    await navigationController.value.popToRoot({ force: true });
}

async function add() {
    await show({
        components: [
            AsyncComponent(() => import('./UIFilterSheetRootView.vue'), { filter: props.filter, appliedHandler: backToFilters, title }),
        ],
    });
}

async function edit(filter: UIFilter, segment: FilterPillSegment, event: MouseEvent) {
    // A filter that no builder can read can only be removed
    if (filter instanceof UnknownUIFilter) {
        return;
    }
    // Relations and filter groups open the same popovers as below the search bar of a table, over the sheet. They
    // change the table right away.
    if (isOrGroup.value) {
        if (segment === 'operator') {
            await presentModeSheet(props.filter, event, () => cleanUpFiltersInGroup(props.filter));
            return;
        }
        await presentGroupPopover(props.filter, segment, event);
        return;
    }
    // The operator opens the list of operators over the sheet, like in a table. A choice applies right away.
    if (filter instanceof GroupUIFilter || segment === 'operator') {
        await editFilterInGroup(props.filter, filter, segment, event);
        return;
    }
    // Other filters open their editor in the sheet, and come back here after Toepassen
    const handlers: UIFilterSheetHandlers = {
        saveHandler: (edited: UIFilter) => replaceFilterInGroup(props.filter, filter, edited),
        deleteHandler: () => removeFilterFromGroup(props.filter, filter),
        appliedHandler: backToFilters,
    };
    const editor = filter.getSheetComponent(handlers);
    if (!editor) {
        return;
    }
    await show({ components: [editor] });
}
</script>
