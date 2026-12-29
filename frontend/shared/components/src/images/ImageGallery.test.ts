import { File as FileStruct, Image, Resolution } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, KeepAlive, nextTick, ref } from 'vue';
import ImageGallery from './ImageGallery.vue';

function createImage(width: number, height: number) {
    const source = new FileStruct({
        id: `${width}x${height}`,
        server: 'https://files.example.com',
        path: `users/1/abc/${width}x${height}.png`,
        name: 'photo.png',
        size: 100,
    });
    return Image.create({ source, resolutions: [new Resolution({ file: source, width, height })] });
}

/**
 * File urls must be http(s), so an svg with the size in the file id is swapped in
 */
function mockSources() {
    vi.spyOn(FileStruct.prototype, 'getPublicPath').mockImplementation(function (this: FileStruct) {
        const [width, height] = this.id.split('x');
        return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="red"/></svg>`);
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

test.each([
    { description: 'smaller than the gallery', width: 92, height: 92 },
    { description: 'narrower than the gallery but tall', width: 92, height: 300 },
    { description: 'wider than the gallery', width: 1200, height: 600 },
    { description: 'taller than the screen', width: 600, height: 2400 },
])('An image $description is not cut off', async ({ width, height }) => {
    mockSources();
    render(ImageGallery, {
        props: { images: [createImage(width, height)] },
        attrs: { style: 'width: 400px;' },
    });

    await vi.waitFor(() => {
        expect(document.querySelector<HTMLImageElement>('.image-box img')?.naturalWidth).toBe(width);
    });

    // The image is centered in its own box, so that box has to match the part that is visible
    const image = document.querySelector('.image-box img')!.getBoundingClientRect();
    const frame = document.querySelector('.image-box .image-component')!.getBoundingClientRect();
    expect(frame.height).toBeGreaterThan(0);
    expect(image.top).toBeCloseTo(frame.top, 0);
    expect(image.bottom).toBeCloseTo(frame.bottom, 0);
});

/**
 * A gallery in the KeepAlive of the navigation, which takes a view out of the document while another view is shown
 */
async function renderKeepAlive(imageCount: number) {
    mockSources();
    const visible = ref(true);
    const images = Array.from({ length: imageCount }, (_, i) => createImage(600 + i, 400));
    render({ render: () => h(KeepAlive, () => visible.value ? h(ImageGallery, { images, style: 'width: 400px;' }) : null) });

    const scrollElement = document.querySelector<HTMLElement>('.image-gallery-images')!;
    const boxes = document.querySelectorAll<HTMLElement>('.image-box');
    const thumbnails = document.querySelectorAll<HTMLElement>('.thumbnail');
    return {
        scrollElement,
        strip: document.querySelector<HTMLElement>('.image-gallery-actions')!,
        boxes,
        thumbnails,
        leaveAndReturn: async () => {
            visible.value = false;
            await nextTick();
            expect(scrollElement.isConnected).toBe(false);
            visible.value = true;
            await nextTick();
            expect(scrollElement.isConnected).toBe(true);
        },
    };
}

test('The chosen image is still shown after leaving the view and going back', async () => {
    const { scrollElement, strip, boxes, thumbnails, leaveAndReturn } = await renderKeepAlive(12);
    thumbnails[8].click();
    await vi.waitFor(() => expect(scrollElement.scrollLeft).toBeCloseTo(boxes[8].offsetLeft, 0), 3000);

    await leaveAndReturn();

    expect(thumbnails[8].classList).toContain('active');
    expect(scrollElement.scrollLeft).toBeCloseTo(boxes[8].offsetLeft, 0);
    // The active thumbnail is in the visible part of the strip
    const thumbnail = thumbnails[8].getBoundingClientRect();
    expect(strip.scrollLeft).toBeGreaterThan(0);
    expect(thumbnail.left).toBeGreaterThanOrEqual(strip.getBoundingClientRect().left);
    expect(thumbnail.right).toBeLessThanOrEqual(strip.getBoundingClientRect().right);

    // Scrolling still changes the active thumbnail
    scrollElement.scrollLeft = boxes[2].offsetLeft;
    await vi.waitFor(() => expect(thumbnails[2].classList).toContain('active'));
});

test('The active thumbnail follows the images after clicking the thumbnail of the visible image', async () => {
    const { scrollElement, boxes, thumbnails } = await renderKeepAlive(5);
    scrollElement.scrollLeft = boxes[1].offsetLeft;
    await vi.waitFor(() => expect(thumbnails[1].classList).toContain('active'));

    thumbnails[1].click();
    // For example a screen reader that scrolls to an image
    scrollElement.scrollLeft = boxes[4].offsetLeft;

    await vi.waitFor(() => expect(thumbnails[4].classList).toContain('active'));
});

test('Clicking the active thumbnail scrolls to its image', async () => {
    const { scrollElement, boxes, thumbnails } = await renderKeepAlive(3);
    // Not far enough to make another image the active one
    scrollElement.style.scrollSnapType = 'none';
    scrollElement.scrollLeft = 100;
    expect(scrollElement.scrollLeft).toBe(100);

    thumbnails[0].click();

    await vi.waitFor(() => expect(scrollElement.scrollLeft).toBe(boxes[0].offsetLeft), 3000);
});
