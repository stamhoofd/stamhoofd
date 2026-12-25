import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { Formatter } from '@stamhoofd/utility';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import STErrorsDefault from '../../src/errors/STErrorsDefault.vue';
import STNavigationBar from '../../src/navigation/STNavigationBar.vue';
import TestAppWithModalStackComponent from './TestAppWithModalStackComponent.vue';

/** Presents `sheet` as a bottom sheet on a phone viewport, like the filter button of a table on a phone. */
export async function openInBottomSheet(sheet: () => ComponentWithProperties) {
    const Opener = defineComponent({
        setup() {
            const present = usePresent();
            const openSheet = () => present({ components: [sheet()], modalDisplayStyle: 'bottom-sheet' });
            return () => h('button', { type: 'button', onClick: openSheet }, 'Open');
        },
    });

    await page.viewport(390, 844);
    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(Opener) },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text), formatPrice: Formatter.price.bind(Formatter), formatPercentage: Formatter.percentage.bind(Formatter) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
            provide: { navigation_bottomSheetSurface: STBottomSheet },
        },
    });
    await page.getByRole('button', { name: 'Open' }).click();
}
