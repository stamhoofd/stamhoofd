import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { GroupUIFilter } from '../GroupUIFilter';
import type { UIFilter } from '../UIFilter';

/** Below this width the active filters open in a bottom sheet, and a table shows no filter pills. */
export const filterBottomSheetWidth = 800;

/**
 * Opens the active filters of a list without filter pills, with Wissen and + Filter: in a bottom sheet on a phone,
 * otherwise below the filter button that was clicked.
 */
export function useFilterListSheet() {
    const present = usePresent();
    const { presentPositionableSheet } = usePositionableSheet();
    const deviceWidth = useDeviceWidth();

    async function presentFilterList(event: MouseEvent, filter: UIFilter) {
        // The root filter of a list always comes from a GroupUIFilterBuilder
        if (!(filter instanceof GroupUIFilter)) {
            return;
        }
        const component = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('../UIFilterListSheetView.vue'), { filter }),
        });
        if (deviceWidth.value < filterBottomSheetWidth) {
            await present({ components: [component], modalDisplayStyle: 'bottom-sheet' });
            return;
        }
        await presentPositionableSheet(event, { components: [component] });
    }

    return { presentFilterList };
}
