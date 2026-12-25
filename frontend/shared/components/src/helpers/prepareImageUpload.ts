import { SimpleError } from '@stamhoofd/common-errors';
import type { ResolutionRequest } from '@stamhoofd/structures';
import type { ImageCrop } from '@stamhoofd/ui/inputs/imageCrop.ts';

/** The API refuses larger images */
const maxFileSize = 10 * 1024 * 1024;

/** Images a browser can crop and scale down. SVGs have no pixels to remove, and the API refuses other types. */
export const editableImageTypes = ['image/jpeg', 'image/png', 'image/webp'];

/** Upload more pixels than needed: the API compresses the image a second time */
const margin = 2;

/** Safari on iOS can't create larger canvases */
const maxCanvasPixels = 16_000_000;

/**
 * Crops a photo and scales it down to what the requested resolutions need, so a large photo of a phone uploads fast and is
 * cheap to process for the API. Throws when the result is still too large to upload.
 */
export async function prepareImageUpload(file: File, resolutions: ResolutionRequest[], crop: ImageCrop | null = null): Promise<File> {
    let result = file;
    if (crop || (editableImageTypes.includes(file.type) && resolutions.length > 0)) {
        try {
            result = await render(file, resolutions, crop);
        } catch (e) {
            console.warn('Could not resize image before uploading', e);
            if (crop) {
                // Never upload the parts the user removed
                throw new SimpleError({
                    code: 'crop_failed',
                    message: $t('Het bijsnijden van deze afbeelding is niet gelukt. Probeer het opnieuw of kies een andere afbeelding.'),
                });
            }
            // The API decides whether the file is valid
        }
    }

    if (result.size > maxFileSize) {
        throw new SimpleError({
            code: 'file_too_large',
            message: $t('De bestandsgrootte is te groot. De afbeelding mag maximaal 10MB groot zijn. Probeer de afbeelding te verkleinen en daarna opnieuw te selecteren.'),
        });
    }
    return result;
}

/**
 * Without a crop: returns the original file when it doesn't get smaller.
 */
async function render(file: File, resolutions: ResolutionRequest[], crop: ImageCrop | null): Promise<File> {
    const url = URL.createObjectURL(file);
    try {
        // Unlike createImageBitmap, an image element applies the rotation of the photo in every browser
        const image = new Image();
        image.src = url;
        await image.decode();
        const { x, y, width, height } = crop ?? { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };

        const largest = Math.sqrt(maxCanvasPixels / (width * height));
        const needed = Math.max(...resolutions.flatMap(r => [(r.width ?? 0) / width, (r.height ?? 0) / height]));
        const scale = Math.min(1, resolutions.length ? Math.max(needed, Math.min(needed * margin, largest)) : largest);
        if (!crop && !(scale < 1)) {
            return file;
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error('Canvas is not available');
        }
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);

        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, file.type, 0.9));
        if (!blob) {
            throw new Error('Canvas could not be exported');
        }

        // A browser that can't create this type returns a png, which can be larger
        if (!crop && (blob.type !== file.type || blob.size >= file.size)) {
            return file;
        }
        // The API stores the image with the type of the file, not with the extension of its name
        return new File([blob], file.name, { type: blob.type });
    } finally {
        URL.revokeObjectURL(url);
    }
}
