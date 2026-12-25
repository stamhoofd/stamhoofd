import { ErrorBox } from '#errors/ErrorBox.ts';
import { reportBrowserException } from '#errors/reportCaughtException';
import { useValidation } from '#errors/useValidation.ts';
import type { Validator } from '#errors/Validator.ts';
import { useFileDrop } from '#hooks/useFileDrop.ts';
import { useImageUpload } from '#hooks/useImageUpload.ts';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Image } from '@stamhoofd/structures';
import { ResolutionRequest } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { ref } from 'vue';
import type { ImageFormat } from './imageFormats.ts';
import { useImageEditor } from './useImageEditor.ts';

/** The images a user can choose in an image input */
export const acceptedImages = 'image/png, image/jpeg, image/webp, image/svg+xml';

/**
 * What every input for an image does: the user chooses or drops a file, crops it, and it is uploaded. An uploaded image can be
 * cropped again.
 */
export function useImageInput(options: {
    /** In error reports */
    name: string;
    model: Ref<Image | null>;
    resolutions: () => ResolutionRequest[] | null;
    isPrivate?: () => boolean;
    /** The validator of the form that saves the image */
    validator?: Validator | null;
    /** Fixed width divided by height. Without it, the user chooses the format. */
    aspectRatio?: number;
    /** Suggested to a user who chooses the format, instead of the general list */
    formats?: () => ImageFormat[] | null;
    /** The image is shown in a circle */
    circle?: boolean;
    /** Saves the uploaded image while the editor is still open, instead of setting the model */
    save?: (image: Image) => Promise<void> | void;
}) {
    const resolutions = () => options.resolutions() ?? [ResolutionRequest.create({ height: 720 })];
    const { upload } = useImageUpload({ resolutions, isPrivate: options.isPrivate });
    const editor = useImageEditor({ aspectRatio: options.aspectRatio, formats: options.formats, resolutions, circle: options.circle, upload, save: options.save });

    const loading = ref(false);
    const errorBox = ref<ErrorBox | null>(null);

    if (options.validator) {
        // Saving would close the view, which cancels the upload
        useValidation(options.validator, () => {
            if (!loading.value) {
                return true;
            }
            errorBox.value = new ErrorBox(new SimpleError({
                code: 'uploading',
                message: 'Image is still uploading',
                human: $t('Wacht tot de afbeelding geüpload is en probeer daarna opnieuw'),
            }));
            return false;
        });
    }

    async function change(edit: () => Promise<Image | null>) {
        if (loading.value) {
            return;
        }
        loading.value = true;
        errorBox.value = null;
        try {
            const image = await edit();
            if (image && !options.save) {
                options.model.value = image;
            }
            // Saving the form in the meantime showed an error
            errorBox.value = null;
        } catch (e) {
            reportBrowserException(`browser.components.${options.name}`, e);
            console.error(e);
            errorBox.value = new ErrorBox(e);
        } finally {
            loading.value = false;
        }
    }

    /** For the change event of a file input */
    async function onChangeFile(event: Event) {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (file) {
            await change(() => editor.editFile(file));
            // Otherwise choosing the same file again does nothing
            input.value = '';
        }
    }

    async function crop() {
        const image = options.model.value;
        if (image) {
            await change(() => editor.editImage(image));
        }
    }

    const { dragging, dropHandlers } = useFileDrop((files) => {
        void change(() => {
            if (files.length > 1) {
                throw new SimpleError({
                    code: 'multiple_files',
                    message: 'Only one image can be dropped at a time',
                    human: $t('Sleep één afbeelding tegelijk.'),
                });
            }
            return editor.editFile(files[0]);
        });
    });

    return { loading, errorBox, dragging, dropHandlers, onChangeFile, crop };
}
