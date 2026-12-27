import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { isEmptyFilter, isEqualFilter } from '@stamhoofd/structures';
import { bottomSheetMaxWidth } from '@stamhoofd/ui/overlays/usePositionableSheet.ts';
import type { ComponentPublicInstance, MaybeRefOrGetter, Ref } from 'vue';
import { computed, nextTick, toValue, useTemplateRef } from 'vue';
import { containsUnknownFilter, GroupUIFilter } from '../GroupUIFilter';
import { createPhoneFilterSheet } from '../phoneFilterSheet';
import type { UIFilter, UIFilterBuilders } from '../UIFilter';
import { UnknownUIFilter } from '../UnknownUIFilter';
import { filterSheetWidth } from './useEditFilterInGroup';

/**
 * The filter of a table or list with a filter button.
 *
 * Above `bottomSheetMaxWidth`, the active filters show as pills below the search bar (ListFilterPills) and the filter
 * button opens the compact filter sheet to add one. Up to that width (phones), the filter button shows a dot when a filter is
 * active and opens the active filters in a bottom sheet.
 *
 * `selectedUIFilter` is the root filter of the list. The filter button creates it from the first builder when it is
 * still null.
 *
 * `defaultFilter` is the filter a list starts with (a permission or recommended filter): an empty list with that filter
 * shows its normal empty message, not that a filter is active. It is the filter of `selectedUIFilter` at setup by default.
 *
 * The view gives its filter button `ref="filterButton"`: it gets the focus when the button that cleared the filters is gone.
 */
export function useListFilter(options: {
    filterBuilders: MaybeRefOrGetter<UIFilterBuilders | null | undefined>;
    selectedUIFilter: Ref<UIFilter | null>;
    defaultFilter?: () => StamhoofdFilter | null;
}) {
    const deviceWidth = useDeviceWidth();
    const { presentPositionableSheet } = usePositionableSheet();
    const { selectedUIFilter } = options;
    const filterButton = useTemplateRef<ComponentPublicInstance>('filterButton');
    const initialFilter = selectedUIFilter.value?.build() ?? null;
    const defaultFilter = options.defaultFilter ?? (() => initialFilter);

    const canFilter = computed(() => !!toValue(options.filterBuilders)?.length);
    const showFilterPills = computed(() => canFilter.value && deviceWidth.value > bottomSheetMaxWidth);
    const rootFilter = computed(() => selectedUIFilter.value instanceof GroupUIFilter ? selectedUIFilter.value : null);

    /** The root filter to show as pills, or null when there are no pills to show. */
    const pillsFilter = computed(() => showFilterPills.value && rootFilter.value?.filters.length ? rootFilter.value : null);

    const builtFilter = computed(() => selectedUIFilter.value?.build() ?? null);

    /**
     * The number of filters, as in the pills, when the filter differs from the default filter: to tell why a list is
     * empty and offer to clear the filters. 0 otherwise.
     */
    const activeFilterCount = computed(() => {
        if (isEmptyFilter(builtFilter.value) || isEqualFilter(builtFilter.value, defaultFilter())) {
            return 0;
        }
        return rootFilter.value?.filters.length || 1;
    });

    /**
     * Whether the filter has a part that no builder could read, such as from an older link. The server refuses it, so
     * an error offers to clear the filters instead of trying again.
     */
    const hasUnknownFilter = computed(() => {
        const filter = selectedUIFilter.value;
        return filter instanceof UnknownUIFilter || (filter instanceof GroupUIFilter && containsUnknownFilter(filter));
    });

    /** The dot on the filter button, for when the active filters don't show as pills. */
    const filterButtonActive = computed(() => !(showFilterPills.value && rootFilter.value) && !isEmptyFilter(builtFilter.value));

    async function editFilter(event: MouseEvent) {
        const builders = toValue(options.filterBuilders);
        if (!builders?.length) {
            return;
        }
        const filter = selectedUIFilter.value ?? builders[0].create();
        if (!selectedUIFilter.value) {
            selectedUIFilter.value = filter;
        }

        // The root filter of a list always comes from a GroupUIFilterBuilder
        if (!(filter instanceof GroupUIFilter)) {
            return;
        }
        if (!showFilterPills.value) {
            await presentPositionableSheet(event, { components: [createPhoneFilterSheet(filter)] });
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
        // “Filters wissen” disappears with the filters, and the focus would fall back to the page
        nextTick(() => {
            const button = filterButton.value?.$el as unknown;
            if (button instanceof HTMLElement && (!document.activeElement || document.activeElement === document.body)) {
                button.focus({ preventScroll: true });
            }
        }).catch(console.error);
    }

    return { canFilter, pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter };
}
