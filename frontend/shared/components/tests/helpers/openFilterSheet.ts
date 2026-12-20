import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { Formatter } from '@stamhoofd/utility';
import { expect } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import STErrorsDefault from '../../src/errors/STErrorsDefault.vue';
import type { GroupUIFilter } from '../../src/filters/GroupUIFilter';
import UIFilterSheetRootView from '../../src/filters/UIFilterSheetRootView.vue';
import STNavigationBar from '../../src/navigation/STNavigationBar.vue';
import { usePositionableSheet } from '../../src/tables/usePositionableSheet';
import TestAppWithModalStackComponent from './TestAppWithModalStackComponent.vue';

/** Opens the compact filter sheet in a positionable sheet with a navigation controller, like the filter button of a table. */
export async function openFilterSheet(filter: GroupUIFilter) {
    const Opener = defineComponent({
        setup() {
            const { presentPositionableSheet } = usePositionableSheet();
            const openSheet = (event: MouseEvent) => presentPositionableSheet(event, {
                // A test renders the view right away, without loading it asynchronously
                // eslint-disable-next-line stamhoofd/async-component-with-properties
                components: [new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(UIFilterSheetRootView, { filter }) })],
            }, { width: 270 });
            return () => h('button', { type: 'button', onClick: openSheet }, 'Open');
        },
    });

    await renderInModalStack(new ComponentWithProperties(Opener));
    await page.getByRole('button', { name: 'Open' }).click();
    await expect.element(page.getByRole('combobox', { name: 'Filter op…' })).toBeInTheDocument();
}

/**
 * Renders `root` in an app with a modal stack, wide enough for positionable sheets.
 * `animations` keeps the transitions of the navigation, which the test renderer stubs by default.
 */
export async function renderInModalStack(root: ComponentWithProperties, options: { animations?: boolean } = {}) {
    await page.viewport(1000, 800);
    render(TestAppWithModalStackComponent, {
        props: { root },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text), STAMHOOFD } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
            stubs: options.animations ? { 'transition': false, 'transition-group': false } : {},
        },
    });
}
