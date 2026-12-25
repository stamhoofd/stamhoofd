import { editableImageTypes } from '#helpers/prepareImageUpload.ts';
import { useContext } from '#hooks/useContext.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import type { Image as ImageStruct, ResolutionRequest } from '@stamhoofd/structures';
import { File as FileStruct, supportedImageTypes } from '@stamhoofd/structures';
import type { ImageCrop, ImageSize } from '@stamhoofd/ui/inputs/imageCrop.ts';
import { getLargestCrop, isSameCrop } from '@stamhoofd/ui/inputs/imageCrop.ts';
import type { InjectionKey } from 'vue';
import { inject, provide } from 'vue';
import ImageEditorView from './ImageEditorView.vue';
import type { ImageFormat } from './imageFormats.ts';
import { defaultImageFormats } from './imageFormats.ts';

/** Without a crop: the whole photo */
type EditedImage = { file: File; crop: ImageCrop | null };

/**
 * The picked photos by the id of the uploaded image. Only the chosen part is uploaded, so this is the only way to choose a larger
 * part afterwards.
 */
type PickedPhotos = Map<string, EditedImage>;
const pickedPhotosKey: InjectionKey<PickedPhotos> = Symbol('pickedPhotos');

/**
 * Every input keeps the photos the user picked until it is unmounted. Call this in a view where one image has multiple inputs, such
 * as an UploadButton and a CropImageButton, so they share them.
 */
export function providePickedPhotos() {
    provide(pickedPhotosKey, new Map());
}

/**
 * Lets the user crop a photo before it is uploaded, or a photo that was uploaded before.
 */
export function useImageEditor(options: {
    /** Fixed width divided by height. Without it, the user chooses the format. */
    aspectRatio?: number;
    /** Suggested to a user who chooses the format, instead of the general list */
    formats?: () => ImageFormat[] | null;
    resolutions: () => ResolutionRequest[];
    /** The photo is shown in a circle */
    circle?: boolean;
    /** Called while the editor is still open: when it fails, the user can try again without cropping again */
    upload: (file: File, crop: ImageCrop | null) => Promise<ImageStruct>;
    /** Saves the uploaded image, also while the editor is still open. Not called when the user closed the editor during the upload. */
    save?: (image: ImageStruct) => Promise<void> | void;
}) {
    const present = usePresent();
    const context = useContext();
    const owner = useRequestOwner();
    const isPhone = useIsPhone();
    // Not as the default of inject: views always claim to provide every key
    const pickedPhotos = inject(pickedPhotosKey, null) ?? new Map<string, EditedImage>();

    /** Returns the uploaded image, or null when the user closes the editor or changes nothing */
    async function open(file: File, previous: EditedImage | null): Promise<ImageStruct | null | 'unreadable'> {
        const aspectRatio = options.aspectRatio ?? null;
        const src = URL.createObjectURL(file);
        try {
            const image = new Image();
            image.src = src;
            try {
                await image.decode();
            } catch {
                return 'unreadable';
            }
            const size = { width: image.naturalWidth, height: image.naturalHeight };
            let closed = false;

            return await new Promise<ImageStruct | null>((resolve, reject) => {
                present({
                    components: [
                        // Loading a view without a connection reloads the page, and the user would lose the form
                        // eslint-disable-next-line stamhoofd/async-component-with-properties
                        new ComponentWithProperties(ImageEditorView, {
                            src,
                            background: createThumbnail(image, size),
                            aspectRatio,
                            formats: options.formats?.() ?? defaultImageFormats,
                            circle: options.circle ?? false,
                            maxZoom: getMaxZoom(size, aspectRatio, options.resolutions()),
                            initialCrop: previous?.crop ?? null,
                            save: async (result: ImageCrop) => {
                                const crop = isWholeImage(result, size) ? null : result;
                                if (previous && isUnchanged(crop, previous.crop)) {
                                    resolve(null);
                                    return;
                                }
                                const uploaded = await options.upload(file, crop);
                                if (closed) {
                                    return;
                                }
                                await options.save?.(uploaded);
                                pickedPhotos.set(uploaded.id, { file, crop });
                                resolve(uploaded);
                            },
                            onClose: () => {
                                closed = true;
                                resolve(null);
                            },
                        }),
                    ],
                    // A phone in landscape is wide enough for a sheet, but too low
                    modalDisplayStyle: isPhone ? 'popup' : 'sheet',
                }).catch(reject);
            });
        } finally {
            URL.revokeObjectURL(src);
        }
    }

    /**
     * Uploads a file the user picked, after cropping it in the editor. Null when the user closes the editor. A file that can't be
     * cropped, such as an SVG, is uploaded as it is.
     */
    async function editFile(file: File): Promise<ImageStruct | null> {
        if (!editableImageTypes.includes(file.type)) {
            return await uploadWhole(file);
        }
        const result = await open(file, null);
        // The API decides whether a file that the browser can't show is valid
        return result === 'unreadable' ? await uploadWhole(file) : result;
    }

    async function uploadWhole(file: File): Promise<ImageStruct> {
        const image = await options.upload(file, null);
        await options.save?.(image);
        return image;
    }

    /**
     * Crops an uploaded image again, and uploads the result as a new image. Null when nothing changed.
     */
    async function editImage(image: ImageStruct): Promise<ImageStruct | null> {
        const previous = pickedPhotos.get(image.id);
        if (previous) {
            const result = await open(previous.file, previous);
            if (result !== 'unreadable') {
                return result;
            }
            // The file was moved or removed on the device
            pickedPhotos.delete(image.id);
        }
        const file = await download(image);
        // The whole uploaded image is the earlier choice: saving without a change uploads nothing
        const result = await open(file, { file, crop: null });
        if (result === 'unreadable') {
            throw createDownloadError();
        }
        return result;
    }

    async function download(image: ImageStruct): Promise<File> {
        try {
            // Without retries or an error: not everyone who can change an image can see the original
            const response = await context.value.authenticatedServer.request({
                method: 'GET',
                path: '/images/' + encodeURIComponent(image.id) + '/source',
                decoder: FileStruct as Decoder<FileStruct>,
                shouldRetry: false,
                owner,
            });
            const original = await downloadFile(response.data);
            if (editableImageTypes.includes(original.type)) {
                return original;
            }
            if (original.type === 'image/svg+xml') {
                return await rasterizeVector(original);
            }
        } catch (e) {
            if (Request.isNetworkError(e)) {
                throw e;
            }
            console.warn('Could not load the original image, using the largest version', e);
        }

        const largest = [...image.resolutions].sort((a, b) => b.width * b.height - a.width * a.height)[0];
        if (!largest) {
            throw createDownloadError();
        }
        try {
            return await downloadFile(largest.file);
        } catch (e) {
            console.error(e);
            throw createDownloadError();
        }
    }

    return { editFile, editImage };
}

function createDownloadError() {
    return new SimpleError({
        code: 'download_failed',
        message: 'Could not download the image',
        human: $t('Deze afbeelding kan niet geopend worden. Kies de afbeelding opnieuw om ze bij te snijden.'),
    });
}

async function downloadFile(file: FileStruct): Promise<File> {
    // The page can have shown this url in an image: that response in the cache can't be read by scripts
    const response = await fetch(file.getPublicPath(), { cache: 'no-store' });
    if (!response.ok) {
        throw new Error('Could not download image: ' + response.status);
    }
    const blob = await response.blob();
    const type = supportedImageTypes.resolveUpload({ contentType: blob.type, filename: file.path });
    return new File([blob], 'image.' + (type?.extension ?? 'png'), { type: type?.contentType ?? blob.type });
}

/** Pixels of a vector, enough to stay sharp in every resolution after cropping it. Throws when the vector has no size of its own. */
async function rasterizeVector(file: File): Promise<File> {
    const src = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = src;
        await image.decode();
        const scale = 3000 / Math.max(image.naturalWidth, image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) {
            throw new Error('Could not rasterize the vector');
        }
        return new File([blob], 'image.png', { type: 'image/png' });
    } finally {
        URL.revokeObjectURL(src);
    }
}

/** Blurring a tiny version is a lot faster than the photo itself. */
function createThumbnail(image: HTMLImageElement, size: ImageSize): string {
    const canvas = document.createElement('canvas');
    const scale = 48 / Math.max(size.width, size.height);
    canvas.width = Math.max(1, Math.round(size.width * scale));
    canvas.height = Math.max(1, Math.round(size.height * scale));
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
}

/** Zooming in until the photo gets blurry, and at least 4 times so a small photo can be cropped too. */
function getMaxZoom(size: ImageSize, aspectRatio: number | null, resolutions: ResolutionRequest[]): number {
    const largest = getLargestCrop(size, aspectRatio);
    const sharp = Math.min(...resolutions.flatMap(r => [
        r.width ? largest.width / r.width : Infinity,
        r.height ? largest.height / r.height : Infinity,
    ]));
    return Number.isFinite(sharp) ? Math.max(4, sharp) : 4;
}

function isWholeImage(crop: ImageCrop, size: ImageSize) {
    return isSameCrop(crop, { x: 0, y: 0, ...size });
}

function isUnchanged(crop: ImageCrop | null, previous: ImageCrop | null) {
    return crop && previous ? isSameCrop(crop, previous) : crop === previous;
}
