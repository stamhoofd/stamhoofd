import { File as FileStruct, Image, Resolution } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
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
