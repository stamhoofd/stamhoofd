import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { GroupUIFilter } from './GroupUIFilter';

/**
 * The filter sheet of a table on a phone, to present as a bottom sheet.
 *
 * With active filters it opens on the list of active filters ("Filters"). Without them it opens the list of all
 * filters right away: once a filter is added, "Filters" with the new pill replaces it. Back from that list closes the sheet,
 * because there is no view before it.
 */
export function createPhoneFilterSheet(filter: GroupUIFilter): ComponentWithProperties {
    const overview = () => AsyncComponent(() => import('./UIFilterListSheetView.vue'), { filter });
    if (filter.filters.length > 0) {
        return new ComponentWithProperties(NavigationController, { root: overview() });
    }

    const sheet: ComponentWithProperties = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('./UIFilterSheetRootView.vue'), {
            filter,
            title: $t('Filters'),
            appliedHandler: async () => {
                const navigationController = sheet.componentInstance() as InstanceType<typeof NavigationController> | null;
                if (!navigationController) {
                    return;
                }
                await navigationController.push({
                    components: [overview()],
                    replace: navigationController.components.length,
                    reverse: true,
                    force: true,
                    // Back in the browser then closes the sheet, instead of bringing back the list and the editor
                    adjustHistory: false,
                });
            },
        }),
    });
    return sheet;
}
