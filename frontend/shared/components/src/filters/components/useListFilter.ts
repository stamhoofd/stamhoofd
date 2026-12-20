import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { isEmptyFilter } from '@stamhoofd/structures';
import type { MaybeRefOrGetter, Ref } from 'vue';
import { computed, toValue } from 'vue';
import { GroupUIFilter } from '../GroupUIFilter';
import type { UIFilter, UIFilterBuilders } from '../UIFilter';
import { filterSheetWidth } from './useEditFilterInGroup';
import { filterBottomSheetWidth, useFilterListSheet } from './useFilterListSheet';

/**
 * The filter of a table or list with a filter button.
 *
 * From `filterBottomSheetWidth`, the active filters show as pills below the search bar (ListFilterPills) and the filter
 * button opens the compact filter sheet to add one. Below it (phones), the filter button shows a dot when a filter is
 * active and opens the active filters in a bottom sheet.
 *
 * `selectedUIFilter` is the root filter of the list. The filter button creates it from the first builder when it is
 * still null.
 */
export function useListFilter(options: {
    filterBuilders: MaybeRefOrGetter<UIFilterBuilders | null | undefined>;
    selectedUIFilter: Ref<UIFilter | null>;
}) {
    const deviceWidth = useDeviceWidth();
    const { presentFilterList } = useFilterListSheet();
    const { presentPositionableSheet } = usePositionableSheet();
    const { selectedUIFilter } = options;

    const canFilter = computed(() => !!toValue(options.filterBuilders)?.length);
    const showFilterPills = computed(() => canFilter.value && deviceWidth.value >= filterBottomSheetWidth);
    const rootFilter = computed(() => selectedUIFilter.value instanceof GroupUIFilter ? selectedUIFilter.value : null);

    /** The root filter to show as pills, or null when there are no pills to show. */
    const pillsFilter = computed(() => showFilterPills.value && rootFilter.value?.filters.length ? rootFilter.value : null);

    /** Whether the selected filter filters anything, e.g. to tell why a list is empty. */
    const hasActiveFilter = computed(() => !!selectedUIFilter.value && !isEmptyFilter(selectedUIFilter.value.build()));

    /** The dot on the filter button, for when the active filters don't show as pills. */
    const filterButtonActive = computed(() => !(showFilterPills.value && rootFilter.value) && hasActiveFilter.value);

    async function editFilter(event: MouseEvent) {
        const builders = toValue(options.filterBuilders);
        if (!builders?.length) {
            return;
        }
        const filter = selectedUIFilter.value ?? builders[0].create();
        if (!selectedUIFilter.value) {
            selectedUIFilter.value = filter;
        }

        if (!showFilterPills.value) {
            await presentFilterList(event, filter);
            return;
        }

        if (!(filter instanceof GroupUIFilter)) {
            return;
        }
        await presentPositionableSheet(event, {
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('../UIFilterSheetRootView.vue'), { filter }),
                }),
            ],
        }, { width: filterSheetWidth });
    }

    function clearFilter() {
        selectedUIFilter.value = null;
    }

    return { canFilter, showFilterPills, pillsFilter, hasActiveFilter, filterButtonActive, editFilter, clearFilter };
}
