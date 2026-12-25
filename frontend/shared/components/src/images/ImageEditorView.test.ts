import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { squareImageFormats } from './imageFormats.ts';
import ImageEditorView from './ImageEditorView.vue';

const src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>');

test.each([
    { aspectRatio: null, mobile: false, buttons: 1 },
    { aspectRatio: null, mobile: true, buttons: 1 },
    { aspectRatio: 1, mobile: false, buttons: 0 },
])('the format can be chosen on every device, except when it is fixed ($aspectRatio, $mobile)', async ({ aspectRatio, mobile, buttons }) => {
    const result = render(ImageEditorView, {
        props: { src, background: src, aspectRatio, formats: squareImageFormats, circle: false, maxZoom: 4, initialCrop: null, save: () => Promise.resolve(), onClose: () => {} },
        global: {
            config: { globalProperties: { $t: (key: string) => $t(key), $isMobile: mobile, $isPhone: false, $isIOS: false, $isAndroid: false } as any },
            directives: { tooltip: {} },
        },
    });

    await expect.poll(() => document.querySelector('.st-image-cropper-frame')).not.toBeNull();
    expect(result.getByRole('button', { name: 'Formaat' }).elements()).toHaveLength(buttons);
});
