import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import type { Decorator } from '@storybook/vue3-vite';
import { provide } from 'vue';
import STBottomSheet from '../src/overlays/STBottomSheet.vue';

/** The navigation of the apps, for a story with a component that presents a menu, such as an STDropdown with `options`. */
export const withNavigation: Decorator = story => ({
    components: { ModalStackComponent },
    setup: () => {
        // Apps provide the surface in VueGlobalHelper.setup
        provide('navigation_bottomSheetSurface', STBottomSheet);
        return { root: new ComponentWithProperties(story()) };
    },
    template: '<ModalStackComponent :root="root" />',
});
