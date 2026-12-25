import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { usePresentLoaded } from '#containers/usePresentLoaded.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { GroupUIFilter } from '../GroupUIFilter';
import { createPhoneFilterSheet } from '../phoneFilterSheet';
import type { UIFilter } from '../UIFilter';

/** Up to and including this width the active filters open in a bottom sheet, and a table shows no filter pills. */
export const filterBottomSheetWidth = 800;

/**
 * Opens the active filters of a list without filter pills, with Wissen and + Filter: in a bottom sheet on a phone,
 * otherwise below the filter button that was clicked. On a phone without active filters, the bottom sheet opens the
 * list of filters right away (see createPhoneFilterSheet).
 */
export function useFilterListSheet() {
    const presentLoaded = usePresentLoaded();
    const { presentPositionableSheet } = usePositionableSheet();
    const deviceWidth = useDeviceWidth();

    async function presentFilterList(event: MouseEvent, filter: UIFilter) {
        // The root filter of a list always comes from a GroupUIFilterBuilder
        if (!(filter instanceof GroupUIFilter)) {
            return;
        }
        if (deviceWidth.value <= filterBottomSheetWidth) {
            // The bottom sheet slides up at the height of its first view, so load that view first
            await presentLoaded({ components: [createPhoneFilterSheet(filter)], modalDisplayStyle: 'bottom-sheet' });
            return;
        }
        const component = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('../UIFilterListSheetView.vue'), { filter }),
        });
        await presentPositionableSheet(event, { components: [component] });
    }

    return { presentFilterList };
}
