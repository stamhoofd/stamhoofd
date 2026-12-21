import STView from '@stamhoofd/ui/layout/STView.vue';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import LoadingBox from './LoadingBox.vue';

const loadingView = () => h(LoadingBox, { view: true, show: true });

function size(element: HTMLElement) {
    const { height, minHeight, maxHeight, contain } = element.style;
    return { height, minHeight, maxHeight, contain };
}

test('sizes its loading view to its content in a bottom sheet, like an STView', () => {
    const inSheet = render(STBottomSheet, { slots: { default: loadingView } });
    expect(size(inSheet.container.querySelector('.loading-view-container')!)).toEqual({ height: 'auto', minHeight: '0px', maxHeight: 'calc(var(--vh) * 100)', contain: 'content' });

    const alone = render(loadingView);
    expect(size(alone.container.querySelector('.loading-view-container')!)).toEqual({ height: '', minHeight: '', maxHeight: '', contain: '' });

    // Only the outermost view of the sheet
    const nested = render(STBottomSheet, { slots: { default: () => h(STView, null, loadingView) } });
    expect(size(nested.container.querySelector('.loading-view-container')!)).toEqual({ height: '', minHeight: '', maxHeight: '', contain: '' });
});
