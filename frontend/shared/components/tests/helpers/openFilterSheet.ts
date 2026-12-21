import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { Formatter } from '@stamhoofd/utility';
import { expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import STErrorsDefault from '../../src/errors/STErrorsDefault.vue';
import { filterSheetWidth } from '../../src/filters/components/useEditFilterInGroup';
import type { GroupUIFilter } from '../../src/filters/GroupUIFilter';
import UIFilterSheetRootView from '../../src/filters/UIFilterSheetRootView.vue';
import STNavigationBar from '../../src/navigation/STNavigationBar.vue';
import { usePositionableSheet } from '../../src/tables/usePositionableSheet';
import TestAppWithModalStackComponent from './TestAppWithModalStackComponent.vue';

/** Opens the compact filter sheet in a positionable sheet with a navigation controller, like the filter button of a table. */
export async function openFilterSheet(filter: GroupUIFilter) {
    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    await openInFilterSheet(new ComponentWithProperties(UIFilterSheetRootView, { filter }));
    await expect.element(page.getByRole('combobox', { name: 'Filter op…' })).toBeInTheDocument();
}

/**
 * Opens `root` in a sheet as wide as the compact filter sheet, below a button at the left or right edge of the window.
 * `animations` keeps the transitions of the navigation, see renderInModalStack.
 */
export async function openInFilterSheet(root: ComponentWithProperties, buttonPosition: 'left' | 'right' = 'left', options: { animations?: boolean } = {}) {
    const Opener = defineComponent({
        setup() {
            const { presentPositionableSheet } = usePositionableSheet();
            const openSheet = (event: MouseEvent) => presentPositionableSheet(event, {
                components: [new ComponentWithProperties(NavigationController, { root })],
            }, { width: filterSheetWidth });
            const style = buttonPosition === 'right' ? { position: 'fixed', top: '0', right: '0' } : undefined;
            return () => h('button', { type: 'button', style, onClick: openSheet }, 'Open');
        },
    });

    await renderInModalStack(new ComponentWithProperties(Opener), options);
    await page.getByRole('button', { name: 'Open' }).click();
}

/**
 * Renders `root` in an app with a modal stack, wide enough for positionable sheets.
 * `animations` keeps the transitions of the navigation, which the test renderer stubs by default.
 * `phone` renders it as wide as a phone on a mobile device instead, where sheets open as a bottom sheet.
 */
export async function renderInModalStack(root: ComponentWithProperties, options: { animations?: boolean; phone?: boolean } = {}) {
    if (options.phone) {
        await page.viewport(390, 844);
    } else {
        await page.viewport(1000, 800);
    }
    render(TestAppWithModalStackComponent, {
        props: { root },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text), STAMHOOFD, $isMobile: !!options.phone } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
            stubs: options.animations ? { 'transition': false, 'transition-group': false } : {},
            provide: options.phone ? { navigation_bottomSheetSurface: STBottomSheet } : {},
        },
    });
}

/**
 * Closes the filters that + Filter of a relation or filter group opens on top of it, after choosing a value of a choice
 * filter: that applies right away and keeps the filters open until Escape.
 */
export async function closeAddFilterSheet() {
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelectorAll('.positionable-sheet').length).toBe(1);
}
