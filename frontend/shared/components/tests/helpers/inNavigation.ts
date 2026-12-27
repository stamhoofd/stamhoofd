import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import type { VNodeChild } from 'vue';
import { defineComponent, h, provide } from 'vue';

/** Renders `content` in the navigation of an app, in which components such as STDropdown present their menu. */
export function inNavigation(content: () => VNodeChild) {
    return defineComponent({
        setup() {
            provide('navigation_bottomSheetSurface', STBottomSheet);
            const root = new ComponentWithProperties(defineComponent({ setup: () => content }));
            return () => h(ModalStackComponent, { root });
        },
    });
}
