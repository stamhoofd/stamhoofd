import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { usePresentLoaded } from '#containers/usePresentLoaded.ts';
import { filterBottomSheetWidth } from '#filters/components/useFilterListSheet.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import type { Column } from '#tables/classes/Column.ts';
import type { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { SortItemDirection } from '@stamhoofd/structures';
import { returnFocusOnClose, usePositionableSheet } from './usePositionableSheet.ts';

/** What the display settings of a table show and change. */
export interface TableDisplay<T> {
    preferences: ReturnType<typeof useTableViewPreferences<T>>;
    columns: readonly Column<T, any>[];
    /** Configurable fields in row order, excluding the fixed title. */
    listFields?: readonly Column<T, any>[];
    mobile: boolean;
    hasListRow: boolean;
    sortBy: Column<T, any> | undefined;
    sortDirection: SortItemDirection;
}

const displaySheetWidth = 320;

/**
 * Opens the display settings of a table: in a bottom sheet on a phone, otherwise below the button that was clicked.
 * The same sheets as the active filters (see useFilterListSheet).
 */
export function useTableDisplaySheet() {
    const presentLoaded = usePresentLoaded();
    const { presentPositionableSheet } = usePositionableSheet();
    const deviceWidth = useDeviceWidth();

    /** `display` has to be reactive, such as the props of a component: a presented view does not get new properties. */
    async function presentTableDisplay<T>(event: MouseEvent, display: TableDisplay<T>, sortHandler: (column: Column<T, any>, direction: SortItemDirection) => void) {
        const createSheet = (title?: string) => new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('./TableDisplaySheetView.vue'), { display, sortHandler, title }),
        });
        if (deviceWidth.value < filterBottomSheetWidth) {
            const sheet = createSheet($t('%1Zb'));
            returnFocusOnClose(sheet, event.currentTarget as HTMLElement);
            // The bottom sheet slides up at the height of its first view, so load that view first
            await presentLoaded({ components: [sheet], modalDisplayStyle: 'bottom-sheet' });
            return;
        }
        await presentPositionableSheet(event, { components: [createSheet()] }, { width: displaySheetWidth });
    }

    return { presentTableDisplay };
}
