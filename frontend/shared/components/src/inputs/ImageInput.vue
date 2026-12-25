<template>
    <STInputBox :title="title" error-fields="*" :error-box="errorBox">
        <template v-if="modelValue && !uploading && hasButtons" #right>
            <div class="image-input-buttons" :style="{ gap: buttonGap + 'px' }">
                <STButton v-if="cropFormat !== undefined" v-tooltip="$t('Bijsnijden')" variant="icon" size="small" icon="crop" :label="$t('Bijsnijden')" :touch-area="{ right: buttonGap / 2 }" @click="cropImage(modelValue)" />
                <STButton v-if="!required" v-tooltip="$t('Foto verwijderen')" variant="icon" size="small" icon="trash" :label="$t('Foto verwijderen')" :touch-area="{ left: buttonGap / 2 }" @click="modelValue = null" />
            </div>
        </template>
        <label class="image-input-box" :class="{square: isSquare, circle, dark, 'auto-height': defaultMaxHeight ? false : showImage}" @click="onClick">
            <span v-if="!required && modelValue && !hasButtons" class="icon trash" />
            <span v-if="(!required && !modelValue && placeholder) || (hasButtons && modelValue && !uploading)" class="icon sync" />

            <Spinner v-if="uploading" />
            <ImageComponent v-else-if="modelValue === null && placeholder" :image="placeholder" :auto-height="true" :max-height="imageMaxHeight" />
            <span v-else-if="modelValue === null" class="icon upload" />
            <ImageComponent v-else :image="modelValue" :auto-height="true" :max-height="circle ? null : (defaultMaxHeight ? 110 : imageMaxHeight)" />
            <input type="file" class="file-upload" accept="image/png, image/jpeg, image/svg+xml" @change="changedFile">
        </label>
    </STInputBox>
</template>

<script setup lang="ts">
import { reportBrowserException } from '#errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Image } from '@stamhoofd/structures';
import { ResolutionRequest } from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import { useImageUpload } from '#hooks/useImageUpload.ts';
import type { ImageCropFormat } from '#images/useImageEditor.ts';
import { useImageEditor } from '#images/useImageEditor.ts';
import { ErrorBox } from '../errors/ErrorBox';
import { useValidation } from '../errors/useValidation';
import type { Validator } from '../errors/Validator';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import Spinner from '../Spinner.vue';
import ImageComponent from '../views/ImageComponent.vue';
import STInputBox from './STInputBox.vue';

const props = withDefaults(
    defineProps<{
        title?: string;
        validator?: Validator | null;
        resolutions?: ResolutionRequest[] | null;
        placeholder?: Image | null;
        required?: boolean;
        dark?: boolean;
        isPrivate?: boolean;
        /** Show the image in a circle, for a picture of a person. Only for square resolutions. */
        circle?: boolean;
        /** Lets the user crop the image before it is uploaded, and again afterwards. */
        cropFormat?: ImageCropFormat;
        /**
         * Maximum height (in pixels) for the displayed image. The image is
         * always shown full width, capped to this height.
         *
         * - Omitted (undefined): defaults to the standard input height.
         * - null: no height cap.
         * - number: caps at that amount of pixels.
         */
        maxHeight?: number | null;
    }>(), {
        title: '',
        validator: null,
        resolutions: null,
        placeholder: null,
        required: true,
        dark: false,
        isPrivate: false,
        circle: false,
        cropFormat: undefined,
        // Keep undefined as a distinct value (see maxHeight docs above).
        maxHeight: undefined,
    },
);

const modelValue = defineModel<Image | null>({ default: null });

const requestedResolutions = computed(() => props.resolutions ?? [ResolutionRequest.create({ height: 720 })]);
const { upload } = useImageUpload({ resolutions: () => requestedResolutions.value, isPrivate: () => props.isPrivate });
const editor = useImageEditor({ format: () => props.cropFormat, resolutions: () => requestedResolutions.value, circle: () => props.circle, upload });

const errorBox = ref<ErrorBox | null>(null);
const uploading = ref(false);

/**
 * A click on the image chooses another one, with a separate button to remove it: a touch screen has no hover to show that a click
 * would remove it.
 */
const hasButtons = computed(() => props.circle || props.cropFormat !== undefined);
/** Between the buttons, in pixels: enough to not remove the image by accident */
const buttonGap = 24;

const isSquare = computed(() => {
    if (props.resolutions === null) {
        return false;
    }
    return !!props.resolutions.every(r => r.width === r.height && r.width);
});

// Whether we are currently displaying an image (the uploaded value or the
// placeholder). In that case the box grows to fit the full-width image.
const showImage = computed(() => !uploading.value && (modelValue.value !== null || props.placeholder !== null));

// When maxHeight is omitted (undefined), we cap the image at the default input
// height via CSS. An explicit null removes the cap; a number caps at that value.
const defaultMaxHeight = computed(() => props.maxHeight === undefined);
const imageMaxHeight = computed(() => (typeof props.maxHeight === 'number' ? props.maxHeight : null));

if (props.validator) {
    // Saving would close the view, which cancels the upload
    useValidation(props.validator, () => {
        if (!uploading.value) {
            return true;
        }
        errorBox.value = new ErrorBox(new SimpleError({
            code: 'uploading',
            message: $t('Wacht tot de afbeelding geüpload is en probeer daarna opnieuw'),
        }));
        return false;
    });
}

function onClick(event: Event) {
    if (!props.required && modelValue.value && !hasButtons.value) {
        event.preventDefault();
        modelValue.value = null;
    }
}

async function changedFile(event: Event) {
    if (!(event.target instanceof HTMLInputElement)) {
        return;
    }
    const target = event.target;

    if (!target.files || target.files.length !== 1) {
        return;
    }
    if (uploading.value) {
        return;
    }

    const file = target.files[0];
    await change(() => editor.editFile(file));

    // Clear selection
    target.value = '';
}

async function cropImage(image: Image) {
    if (!uploading.value) {
        await change(() => editor.editImage(image));
    }
}

async function change(edit: () => Promise<Image | null>) {
    uploading.value = true;
    errorBox.value = null;

    try {
        modelValue.value = await edit() ?? modelValue.value;
        // Saving the form in the meantime showed an error
        errorBox.value = null;
    } catch (e) {
        reportBrowserException('browser.components.image_input', e);
        console.error(e);
        errorBox.value = new ErrorBox(e);
    } finally {
        uploading.value = false;
    }
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.image-input-buttons {
    display: flex;
}

.image-input-box {
    @extend %style-input;
    @extend %style-input-shadow;
    border: $border-width solid $color-gray-2;
    color: $color-gray-5;
    background: $color-background-shade;
    border-radius: $border-radius;
    padding: 5px 15px;
    height: 120px;
    margin: 0;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: border-color 0.2s, color 0.2s;
    outline: none;
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
    cursor: pointer;
    touch-action: manipulation;
    position: relative;

    &.dark {
        @include dark-modus;
    }

    &:hover {
        border-color: $color-primary-gray-light;
        color: $color-primary;
    }

    &:active {
        border-color: $color-primary;
        color: $color-primary;
    }

    // Square only applies to the empty (placeholder) box. As soon as an image
    // is shown, the box grows to fit the full-width image.
    &.square {
        width: 120px;
    }

    // When an image is displayed, let the box grow to match the full-width
    // image (height follows the image's aspect ratio, capped by maxHeight).
    &.auto-height {
        height: auto;
        min-height: 120px;
        padding: 5px;
    }

    &.circle {
        padding: 0;
        border-radius: 50%;
        overflow: hidden;

        .image-component, .icon.sync {
            border-radius: inherit;
        }
    }

    .file-upload {
        display: none;
    }

    .image-component {
        width: 100%;
        height: 100%;
        border-radius: $border-radius;
    }

    .icon.trash, .icon.sync {
        display: flex;
        align-items: center;
        justify-content: center;
        position: absolute;
        left: 0;
        right: 0;
        top: 0;
        bottom: 0;
        background: $color-background;
        text-align: center;
        opacity: 0;
        width: 100%;
        height: 100%;
        z-index: 1;
        transition: opacity 0.2s;
        border-radius: $border-radius;
    }

    .icon.trash {
        color: $color-error;
    }

    &:hover {
        .icon.trash, .icon.sync {
            opacity: 1;
        }
    }
}

</style>
