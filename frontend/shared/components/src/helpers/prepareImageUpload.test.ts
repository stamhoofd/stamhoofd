import { ResolutionFit, ResolutionRequest } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { prepareImageUpload } from './prepareImageUpload.ts';

const profile = [ResolutionRequest.create({ width: 240, height: 240, fit: ResolutionFit.Cover })];

afterEach(() => {
    vi.restoreAllMocks();
});

/** Red at the top left, green at the bottom right, transparent everywhere else */
async function createPhoto(width: number, height: number, type = 'image/jpeg') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'rgb(255, 0, 0)';
    context.fillRect(0, 0, width / 2, height / 4);
    context.fillStyle = 'rgb(0, 255, 0)';
    context.fillRect(width / 2, height / 2, width / 2, height / 2);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), type, 0.9));
    return new File([blob], 'photo.' + type.split('/')[1], { type });
}

/** Adds an EXIF orientation of 6: a phone that was held upright */
async function rotate(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const exif = [0xFF, 0xE1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4D, 0x4D, 0, 0x2A, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    return new File([bytes.slice(0, 2), new Uint8Array(exif), bytes.slice(2)], file.name, { type: file.type });
}

async function read(file: File) {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.src = url;
    await image.decode();
    URL.revokeObjectURL(url);
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return {
        size: [image.naturalWidth, image.naturalHeight],
        /** The color at a position from 0 to 1 */
        color: (x: number, y: number) => {
            const [red, green, , alpha] = context.getImageData(x * image.naturalWidth, y * image.naturalHeight, 1, 1).data;
            return alpha < 50 ? 'transparent' : red > 200 && green < 60 ? 'red' : green > 200 && red < 60 ? 'green' : 'other';
        },
    };
}

test('scales a photo down to twice the needed pixels', async () => {
    const file = await createPhoto(1600, 1200);

    const result = await prepareImageUpload(file, profile);

    expect([result.name, result.type]).toEqual([file.name, file.type]);
    expect((await read(result)).size).toEqual([640, 480]);
});

test('applies the rotation of a photo', async () => {
    const result = await read(await prepareImageUpload(await rotate(await createPhoto(1600, 1200)), profile));

    expect(result.size).toEqual([480, 640]);
    // The top left of the sensor is the top right of the photo
    expect(result.color(0.9, 0.2)).toBe('red');
});

test('keeps transparency and the type', async () => {
    const result = await prepareImageUpload(await createPhoto(1600, 1600, 'image/png'), profile);

    expect(result.type).toBe('image/png');
    expect((await read(result)).color(0.1, 0.9)).toBe('transparent');
});

test('only uploads the chosen part', async () => {
    const file = await createPhoto(1600, 1200);

    const result = await read(await prepareImageUpload(file, profile, { x: 800, y: 600, width: 600, height: 600 }));

    expect(result.size).toEqual([480, 480]);
    expect([result.color(0.05, 0.05), result.color(0.95, 0.95)]).toEqual(['green', 'green']);
});

test('keeps the pixels of the chosen part without resolutions', async () => {
    const result = await prepareImageUpload(await createPhoto(1600, 1200), [], { x: 800, y: 600, width: 600, height: 300 });

    expect((await read(result)).size).toEqual([600, 300]);
});

test('does not enlarge a small part', async () => {
    const result = await prepareImageUpload(await createPhoto(400, 400), profile, { x: 0, y: 0, width: 100, height: 100 });

    expect((await read(result)).size).toEqual([100, 100]);
});

test('leaves small photos, vectors and files the browser can not read as they are', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const small = await createPhoto(300, 300);
    const vector = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="9000" height="9000"/>'], 'logo.svg', { type: 'image/svg+xml' });
    const unreadable = new File(['not an image'], 'photo.jpg', { type: 'image/jpeg' });

    for (const file of [small, vector, unreadable]) {
        expect(await prepareImageUpload(file, profile)).toBe(file);
    }
});

test('refuses a file that is still larger than 10 MB', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const file = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'photo.jpg', { type: 'image/jpeg' });

    await expect(prepareImageUpload(file, profile)).rejects.toMatchObject({ code: 'file_too_large' });
});

test('never uploads the whole photo when cropping fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const file = await createPhoto(400, 400);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(null));

    await expect(prepareImageUpload(file, profile, { x: 0, y: 0, width: 100, height: 100 })).rejects.toMatchObject({ code: 'crop_failed' });
});
