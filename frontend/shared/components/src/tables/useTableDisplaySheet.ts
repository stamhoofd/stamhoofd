import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { Column } from '#tables/classes/Column.ts';
import type { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { SortItemDirection } from '@stamhoofd/structures';
import { usePositionableSheet } from './usePositionableSheet.ts';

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

/** Opens the display settings of a table below the button that was clicked, or in a bottom sheet on a phone (see usePositionableSheet). */
export function useTableDisplaySheet() {
    const { presentPositionableSheet } = usePositionableSheet();

    /** `display` has to be reactive, such as the props of a component: a presented view does not get new properties. */
    async function presentTableDisplay<T>(event: MouseEvent, display: TableDisplay<T>, sortHandler: (column: Column<T, any>, direction: SortItemDirection) => void) {
        await presentPositionableSheet(event, {
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('./TableDisplaySheetView.vue'), { display, sortHandler }),
                }),
            ],
        }, { width: 340 });
    }

    return { presentTableDisplay };
}
