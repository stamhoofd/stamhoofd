// Test page for the bottom sheet, only built for the Playwright tests (tests/playwright/src/tests/bottom-sheet.phone.spec.ts).
// The apps do not use a bottom sheet yet, so the tests open one here, with the same surface and history handling as the apps.
import 'virtual:vite-svg-2-webfont.css';

import { ComponentWithProperties, HistoryManager, ModalStackComponent } from '@stamhoofd/browser-navigation';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { installWebEnvironment } from '@stamhoofd/web-environment/WebEnvironment';
import { createApp, h } from 'vue';

import BottomSheetPlaygroundView from './BottomSheetPlaygroundView.vue';

// AsyncComponent needs the app environment (translations, STAMHOOFD) for its loading and error views; this page does not have it
const app = createApp({
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    setup: () => () => h(ModalStackComponent, { root: new ComponentWithProperties(BottomSheetPlaygroundView) }),
});
installWebEnvironment(app, { os: 'web', isNative: false, isPhone: true, isMobile: true, isTouch: true });
app.provide('navigation_bottomSheetSurface', STBottomSheet);
HistoryManager.activate();
app.mount('#app');
