import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import ImportErrorView from './ImportErrorView.vue';

// $t and STErrorsDefault are installed by an app
const global = { mocks: { $t: (key: string) => key }, stubs: { STErrorsDefault: true } };
const errorView = () => h(ImportErrorView, { load: () => new Promise<ComponentWithProperties>(() => {}) });

test('sizes itself to its content in a bottom sheet, like an STView', () => {
    const inSheet = render(STBottomSheet, { slots: { default: errorView }, global });
    const view = inSheet.container.querySelector<HTMLElement>('.import-error-view')!;
    expect([view.style.height, view.style.contain]).toEqual(['auto', 'content']);

    const alone = render(errorView, { global });
    expect(alone.container.querySelector<HTMLElement>('.import-error-view')!.getAttribute('style')).toBeNull();
});
