import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { Image, ResolutionRequest, Version } from '@stamhoofd/structures';
import type { ImageCrop } from '@stamhoofd/ui/inputs/imageCrop.ts';
import { ref } from 'vue';

import { prepareImageUpload } from '../helpers/prepareImageUpload.ts';
import { useRequestOwner } from './networking/useRequestOwner';
import { useContext } from './useContext.ts';

/**
 * Uploads a single image file to /upload-image and returns the resulting Image.
 * Throws a SimpleError when the file is too large or is not an image.
 */
export function useImageUpload(options: { resolutions: () => ResolutionRequest[] | null; isPrivate?: () => boolean }) {
    const context = useContext();
    const owner = useRequestOwner();
    const uploading = ref(false);

    async function upload(file: File, crop: ImageCrop | null = null): Promise<Image> {
        if (!file.type.startsWith('image/')) {
            throw new SimpleError({
                code: 'invalid_file_type',
                message: $t('%Zy8'),
            });
        }

        const resolutions = options.resolutions() ?? [ResolutionRequest.create({ height: 720 })];

        Request.cancelAll(owner);
        uploading.value = true;

        try {
            const formData = new FormData();
            formData.append('file', await prepareImageUpload(file, resolutions, crop));
            formData.append('resolutions', JSON.stringify(resolutions.map(r => r.encode({ version: Version }))));

            const response = await context.value.optionalAuthenticatedServer.request({
                method: 'POST',
                path: '/upload-image',
                body: formData,
                decoder: Image as Decoder<Image>,
                timeout: 60 * 1000,
                shouldRetry: false,
                owner,
                query: {
                    private: options.isPrivate?.() ? true : undefined,
                },
            });
            return response.data;
        } finally {
            uploading.value = false;
        }
    }

    return { uploading, upload };
}
