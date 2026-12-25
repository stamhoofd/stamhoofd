import '@stamhoofd/scss/base/text-styles-output.scss';
import '@stamhoofd/scss/components/buttons.scss';
import { beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { landscapePhoto } from '../../tests/sampleImages.ts';
import type { ImageCrop, ImageSize } from './imageCrop.ts';
import { getLargestCrop } from './imageCrop.ts';
import STImageCropper from './STImageCropper.vue';

beforeEach(async () => {
    await page.viewport(800, 700);
});

/** 648 × 420 px of room for the frame: 700 × 500 without the padding */
async function renderCropper(props: Record<string, unknown> = {}, initial: ImageCrop | null = null) {
    const crop = ref<ImageCrop | null>(initial);
    const cropper = ref<InstanceType<typeof STImageCropper> | null>(null);
    let size: ImageSize | null = null;
    render({
        setup: () => () => h('div', { style: 'position: absolute; left: 0; top: 0; width: 700px; height: 500px; overflow: hidden' }, h(STImageCropper, {
            'src': landscapePhoto,
            ...props,
            'ref': cropper,
            'modelValue': crop.value,
            'onUpdate:modelValue': (value: ImageCrop | null) => crop.value = value,
            'onLoad': (value: ImageSize) => size = value,
        })),
    });
    await expect.poll(() => document.querySelector('.st-image-cropper-frame')).not.toBeNull();
    const stage = document.querySelector<HTMLElement>('.st-image-cropper')!;
    return {
        crop,
        cropper: () => cropper.value!,
        size: size as unknown as ImageSize,
        stage,
        frame: () => document.querySelector('.st-image-cropper-frame')!.getBoundingClientRect(),
        reset: () => document.querySelector<HTMLElement>('[data-testid="reset-crop-button"]'),
    };
}

/** A browser also updates the view between two events */
async function touch(target: Element, type: string, pointerId: number, x: number, y: number) {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0 }));
    await nextTick();
}

/** Synthetic pointers can't be captured */
function allowSyntheticPointers() {
    vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(() => {});
}

async function wheel(target: Element, init: WheelEventInit) {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    await nextTick();
    return event;
}

test('starts with the largest crop of the format, without handles or a reset button', async () => {
    const { crop, size, frame, reset } = await renderCropper({ aspectRatio: 1 });

    expect(crop.value).toEqual(getLargestCrop(size, 1));
    expect(frame().width).toBeCloseTo(frame().height, 1);
    expect(document.querySelectorAll('.st-image-cropper-handle')).toHaveLength(0);
    expect(reset()).toBeNull();
});

test('starts with the whole image and eight handles without a format', async () => {
    const { crop, size } = await renderCropper();

    expect(crop.value).toEqual({ x: 0, y: 0, ...size });
    expect(document.querySelectorAll('.st-image-cropper-handle')).toHaveLength(8);
});

test('keeps an earlier crop', async () => {
    const earlier = { x: 100, y: 50, width: 400, height: 200 };
    const { crop, frame, reset } = await renderCropper({}, earlier);

    expect(crop.value).toEqual(earlier);
    expect(frame().width / frame().height).toBeCloseTo(2, 1);
    expect(reset()).not.toBeNull();
});

test('reports an image that can not be shown', async () => {
    const onError = vi.fn();
    render(STImageCropper, { props: { src: 'data:image/png;base64,invalid', onError } });

    await expect.poll(() => onError.mock.calls.length).toBe(1);
});

test('dragging moves the image with the pointer, and stops at its edge', async () => {
    allowSyntheticPointers();
    const { crop, size, stage, frame } = await renderCropper({ aspectRatio: 1 });
    const start = crop.value!;
    const scale = frame().width / start.width;

    await touch(stage, 'pointerdown', 1, 300, 300);
    await touch(stage, 'pointermove', 1, 280, 300);
    expect(crop.value!.x).toBeCloseTo(start.x + 20 / scale, 1);
    await touch(stage, 'pointermove', 1, -5000, 300);
    expect(crop.value!.x).toBeCloseTo(size.width - start.width, 1);
    await touch(stage, 'pointerup', 1, -5000, 300);

    await touch(stage, 'pointermove', 1, 300, 300);
    expect(crop.value!.x).toBeCloseTo(size.width - start.width, 1);
});

test('two fingers zoom around the point between them, and lifting one does not move the image', async () => {
    allowSyntheticPointers();
    const { crop, stage } = await renderCropper({ aspectRatio: 1 });
    const start = crop.value!;

    await touch(stage, 'pointerdown', 1, 300, 280);
    await touch(stage, 'pointerdown', 2, 400, 280);
    await touch(stage, 'pointermove', 1, 250, 280);
    await touch(stage, 'pointermove', 2, 450, 280);
    const pinched = crop.value!;
    expect(pinched.width).toBeCloseTo(start.width / 2, 1);

    await touch(stage, 'pointerup', 2, 450, 280);
    await touch(stage, 'pointermove', 1, 250, 280);
    expect(crop.value).toEqual(pinched);
});

test('a handle changes the format, and the crop fills the room again after releasing it', async () => {
    allowSyntheticPointers();
    const { crop, size, frame } = await renderCropper();
    const handle = document.querySelector('[data-handle="right"]')!;
    const before = frame();

    await touch(handle, 'pointerdown', 1, before.right, 250);
    await touch(handle, 'pointermove', 1, before.right - 400, 250);
    expect(crop.value!.height).toBe(size.height);
    expect(crop.value!.x).toBe(0);
    // The image stays where it is while the edge follows the pointer
    expect(frame().left).toBeCloseTo(before.left, 0);
    expect(frame().right).toBeCloseTo(before.right - 400, 0);

    await touch(handle, 'pointerup', 1, before.right - 400, 250);
    await expect.poll(() => Math.round((frame().left + frame().right) / 2)).toBe(350);
});

test('an edge keeps the ratio while shift is pressed', async () => {
    allowSyntheticPointers();
    const { crop, size, frame } = await renderCropper();
    const handle = document.querySelector('[data-handle="right"]')!;
    const { right } = frame();
    const move = async (shiftKey: boolean) => {
        handle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: right - 200, clientY: 250, button: -1, shiftKey }));
        await nextTick();
        return crop.value!.width / crop.value!.height;
    };

    await touch(handle, 'pointerdown', 1, right, 250);
    expect(await move(false)).toBeLessThan(size.width / size.height - 0.1);
    expect(await move(true)).toBeCloseTo(size.width / size.height, 5);

    // Without moving the pointer
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }));
    expect(crop.value!.width / crop.value!.height).toBeLessThan(size.width / size.height - 0.1);
});

test('an arrow key moves a corner over the full distance, also of a wide crop', async () => {
    const { crop, frame } = await renderCropper({}, { x: 0, y: 200, width: 800, height: 100 });
    const start = crop.value!;
    const scale = frame().height / start.height;

    document.querySelector<HTMLElement>('[data-handle="bottom-right"]')!.focus();
    await userEvent.keyboard('{ArrowUp}');

    expect(crop.value!.height).toBeCloseTo(start.height - 10 / scale, 1);
    expect(crop.value!.width / crop.value!.height).toBeCloseTo(8, 5);
});

test('changes the format at once', async () => {
    const { crop, size, cropper } = await renderCropper();

    cropper().changeRatio(1);

    expect(crop.value).toEqual(getLargestCrop(size, 1));
});

test('only zooms with the scroll wheel while a modifier key is pressed', async () => {
    const { crop, stage } = await renderCropper({ aspectRatio: 1 });
    const start = crop.value!;

    // Browsers turn a scroll with shift into a horizontal one
    expect((await wheel(stage, { deltaX: -100, shiftKey: true, clientX: 350, clientY: 280 })).defaultPrevented).toBe(true);
    const shift = crop.value!.width;
    expect(shift).toBeLessThan(start.width);

    // A trackpad pinch
    await wheel(stage, { deltaY: -5, ctrlKey: true, clientX: 350, clientY: 280 });
    expect(crop.value!.width).toBeLessThan(shift);
});

test('scrolls the image with a mouse or trackpad, up to its edges', async () => {
    const { crop, size, frame, stage } = await renderCropper({}, { x: 400, y: 200, width: 400, height: 200 });
    const start = crop.value!;
    const scale = frame().width / start.width;

    expect((await wheel(stage, { deltaY: 30, clientX: 350, clientY: 280 })).defaultPrevented).toBe(true);
    expect(crop.value!.y).toBeCloseTo(start.y + 30 / scale, 1);
    expect(crop.value).toMatchObject({ x: start.x, width: start.width, height: start.height });

    await wheel(stage, { deltaX: -30, clientX: 350, clientY: 280 });
    expect(crop.value!.x).toBeCloseTo(start.x - 30 / scale, 1);

    await wheel(stage, { deltaY: 100_000, clientX: 350, clientY: 280 });
    expect(crop.value!.y).toBeCloseTo(size.height - start.height, 1);
});

test('tells when the crop is changing, until the gesture ends', async () => {
    allowSyntheticPointers();
    const { cropper, stage } = await renderCropper({ aspectRatio: 1 });

    await touch(stage, 'pointerdown', 1, 300, 300);
    expect(cropper().moving).toBe(false);
    await touch(stage, 'pointermove', 1, 280, 300);
    expect(cropper().moving).toBe(true);
    await expect.poll(() => getComputedStyle(document.querySelector('.st-image-cropper-reset')!).opacity).toBe('0');
    await touch(stage, 'pointerup', 1, 280, 300);
    expect(cropper().moving).toBe(false);

    await wheel(stage, { deltaY: -100, shiftKey: true, clientX: 350, clientY: 280 });
    expect(cropper().moving).toBe(true);
    await expect.poll(() => cropper().moving).toBe(false);
});

test('zooms with buttons outside the component, up to the limits', async () => {
    const { crop, cropper } = await renderCropper({ aspectRatio: 1, maxZoom: 1.5 });
    const start = crop.value!;
    expect([cropper().canZoomIn, cropper().canZoomOut]).toEqual([true, false]);

    cropper().zoomIn();
    await nextTick();
    cropper().zoomIn();
    await expect.poll(() => [cropper().canZoomIn, cropper().canZoomOut]).toEqual([false, true]);
    expect(crop.value!.width).toBeCloseTo(start.width / 1.5, 1);
});

test('the reset button restores the largest crop, and leaves the focus in the component', async () => {
    const { crop, size, cropper, stage, frame, reset } = await renderCropper({ aspectRatio: 1 });
    cropper().zoomIn();
    await expect.poll(reset).not.toBeNull();
    // Above the frame, so it never covers the crop
    expect(reset()!.getBoundingClientRect().bottom).toBeLessThan(frame().top);

    await userEvent.click(reset()!);

    expect(crop.value).toEqual(getLargestCrop(size, 1));
    await expect.poll(reset).toBeNull();
    expect(document.activeElement).toBe(stage);
});

test('works with the keyboard', async () => {
    const { crop, stage } = await renderCropper();
    const start = crop.value!;
    stage.focus();

    await userEvent.keyboard('+');
    const zoomed = crop.value!;
    expect(zoomed.width).toBeLessThan(start.width);
    await userEvent.keyboard('{ArrowRight}');
    expect(crop.value!.x).toBeGreaterThan(zoomed.x);
    await userEvent.keyboard('-');
    expect(crop.value!.width).toBeCloseTo(start.width, 0);

    document.querySelector<HTMLElement>('[data-handle="left"]')!.focus();
    const x = crop.value!.x;
    await userEvent.keyboard('{ArrowRight}');
    expect(crop.value!.x).toBeGreaterThan(x);
    expect(crop.value!.x + crop.value!.width).toBeCloseTo(start.width, 0);
});

test('a new image starts over', async () => {
    const { crop } = await renderCropper({ aspectRatio: 1 });
    const src = ref(landscapePhoto);
    const other = ref<ImageCrop | null>({ x: 0, y: 0, width: 10, height: 10 });
    render({ setup: () => () => h(STImageCropper, { 'src': src.value, 'modelValue': other.value, 'aspectRatio': 1, 'onUpdate:modelValue': (value: ImageCrop | null) => other.value = value }) });
    await expect.poll(() => document.querySelectorAll('.st-image-cropper-frame').length).toBe(2);

    src.value = landscapePhoto + '#2';
    await expect.poll(() => other.value).toEqual(crop.value);
});
