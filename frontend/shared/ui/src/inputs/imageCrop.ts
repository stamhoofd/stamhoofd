/** A part of an image, in pixels of the image itself */
export type ImageCrop = { x: number; y: number; width: number; height: number };

export type ImageSize = { width: number; height: number };

type Point = { x: number; y: number };

/** The edges a handle moves: -1 is left or top, 1 is right or bottom, 0 leaves that direction alone */
export type CropHandle = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

function clamp(value: number, min: number, max: number) {
    return Math.min(Math.max(value, min), Math.max(min, max));
}

/** The largest crop with this ratio (width / height), in the middle of the image. Without a ratio: the whole image. */
export function getLargestCrop(image: ImageSize, aspectRatio: number | null): ImageCrop {
    const ratio = aspectRatio ?? image.width / image.height;
    const width = Math.min(image.width, image.height * ratio);
    const height = width / ratio;
    return { x: (image.width - width) / 2, y: (image.height - height) / 2, width, height };
}

/** How many times smaller the crop is than the largest crop with its ratio */
export function getCropZoom(crop: ImageCrop, image: ImageSize): number {
    return getLargestCrop(image, crop.width / crop.height).width / crop.width;
}

/** Equal up to a pixel of the image, which is the rounding of a zoom in and out again */
export function isSameCrop(a: ImageCrop, b: ImageCrop): boolean {
    return (['x', 'y', 'width', 'height'] as const).every(key => Math.abs(a[key] - b[key]) < 1);
}

/** Moves the crop back inside the image */
function keepInside(crop: ImageCrop, image: ImageSize): ImageCrop {
    return {
        ...crop,
        x: clamp(crop.x, 0, image.width - crop.width),
        y: clamp(crop.y, 0, image.height - crop.height),
    };
}

export function moveCrop(crop: ImageCrop, dx: number, dy: number, image: ImageSize): ImageCrop {
    return keepInside({ ...crop, x: crop.x + dx, y: crop.y + dy }, image);
}

/**
 * Zooms in (factor > 1) or out. The part of the image at `from` ends up at `to`: both are positions in the crop, from 0 to 1.
 * They are equal while zooming around the pointer, and differ when two fingers move while they pinch.
 */
export function zoomCrop(crop: ImageCrop, factor: number, image: ImageSize, maxZoom: number, from: Point, to: Point = from): ImageCrop {
    const largest = getLargestCrop(image, crop.width / crop.height);
    const width = clamp(crop.width / factor, Math.min(crop.width, largest.width / maxZoom), largest.width);
    const height = width * (crop.height / crop.width);
    return keepInside({
        x: crop.x + from.x * crop.width - to.x * width,
        y: crop.y + from.y * crop.height - to.y * height,
        width,
        height,
    }, image);
}

/** Moves the edges of a handle, while the opposite edges stay where they are */
export function resizeCrop(crop: ImageCrop, handle: CropHandle, dx: number, dy: number, image: ImageSize, maxZoom: number): ImageCrop {
    const minSize = Math.min(image.width, image.height) / maxZoom;

    const resize = (start: number, size: number, direction: -1 | 0 | 1, delta: number, max: number): [number, number] => {
        const end = start + size;
        const min = Math.min(size, minSize);
        if (direction === -1) {
            const moved = clamp(start + delta, 0, end - min);
            return [moved, end - moved];
        }
        if (direction === 1) {
            return [start, clamp(end + delta, start + min, max) - start];
        }
        return [start, size];
    };

    const [x, width] = resize(crop.x, crop.width, handle.x, dx, image.width);
    const [y, height] = resize(crop.y, crop.height, handle.y, dy, image.height);
    return { x, y, width, height };
}
