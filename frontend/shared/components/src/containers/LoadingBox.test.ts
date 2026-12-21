import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import ImportErrorView from './ImportErrorView.vue';
import LoadingBox from './LoadingBox.vue';

// ImportErrorView uses the $t and STErrorsDefault that an app installs
const global = { mocks: { $t: (key: string) => key }, stubs: { STErrorsDefault: true } };
const sheetSize = { height: 'auto', minHeight: '0px', maxHeight: 'calc(var(--vh) * 100)', contain: 'content' };

function size(container: HTMLElement) {
    const { height, minHeight, maxHeight, contain } = container.querySelector<HTMLElement>('.st-view')!.style;
    return { height, minHeight, maxHeight, contain };
}

test.each([
    ['loading view', () => h(LoadingBox, { view: true, show: true })],
    ['import error view', () => h(ImportErrorView, { load: () => new Promise<ComponentWithProperties>(() => {}) })],
])('sizes the %s to its content in a bottom sheet, like an STView', (_, view) => {
    expect(size(render(STBottomSheet, { slots: { default: view }, global }).container)).toEqual(sheetSize);
    expect(size(render(view, { global }).container)).toEqual({ height: '', minHeight: '', maxHeight: '', contain: '' });
});
