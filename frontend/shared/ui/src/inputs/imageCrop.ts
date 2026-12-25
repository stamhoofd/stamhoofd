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

/** The crop with another ratio (width / height), equally zoomed in and around the same point */
export function changeCropRatio(crop: ImageCrop, ratio: number, image: ImageSize): ImageCrop {
    const width = getLargestCrop(image, ratio).width / getCropZoom(crop, image);
    const height = width / ratio;
    return keepInside({ x: crop.x + (crop.width - width) / 2, y: crop.y + (crop.height - height) / 2, width, height }, image);
}

/**
 * Moves the edges of a handle, while the opposite edges stay where they are. A corner always keeps the ratio. An edge only does
 * with `keepRatio`: the other direction then grows or shrinks on both sides.
 */
export function resizeCrop(crop: ImageCrop, handle: CropHandle, dx: number, dy: number, image: ImageSize, maxZoom: number, keepRatio = false): ImageCrop {
    return keepRatio || (handle.x !== 0 && handle.y !== 0)
        ? resizeWithRatio(crop, handle, dx, dy, image, maxZoom)
        : resizeFreely(crop, handle, dx, dy, image, maxZoom);
}

function resizeWithRatio(crop: ImageCrop, handle: CropHandle, dx: number, dy: number, image: ImageSize, maxZoom: number): ImageCrop {
    const { x, y, width, height } = crop;
    // A corner follows the pointer along the diagonal of the crop
    const moved = handle.x * dx * width + handle.y * dy * height;
    const scale = 1 + moved / ((handle.x * width) ** 2 + (handle.y * height) ** 2);

    const getRoom = (start: number, size: number, direction: -1 | 0 | 1, max: number) => ({ '-1': start + size, '0': max, '1': max - start })[direction];
    const maxScale = Math.min(getRoom(x, width, handle.x, image.width) / width, getRoom(y, height, handle.y, image.height) / height);
    // As small as zooming in can make it
    const minScale = getLargestCrop(image, width / height).width / maxZoom / width;
    const newScale = clamp(scale, Math.min(1, minScale), maxScale);

    const newWidth = width * newScale;
    const newHeight = height * newScale;
    return keepInside({
        x: x + (width - newWidth) * (1 - handle.x) / 2,
        y: y + (height - newHeight) * (1 - handle.y) / 2,
        width: newWidth,
        height: newHeight,
    }, image);
}

function resizeFreely(crop: ImageCrop, handle: CropHandle, dx: number, dy: number, image: ImageSize, maxZoom: number): ImageCrop {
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
