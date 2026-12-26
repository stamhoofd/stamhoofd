<template>
    <STInputBox :title="title" error-fields="*" :error-box="errorBox">
        <template v-if="modelValue && !loading" #right>
            <div class="image-input-buttons" :style="{ gap: buttonGap + 'px' }">
                <STButton v-tooltip="$t('Bijsnijden')" variant="icon" size="small" icon="crop" :label="$t('Bijsnijden')" :touch-area="{ right: buttonGap / 2 }" @click="crop" />
                <STButton v-if="!required" v-tooltip="$t('%CJ')" variant="icon" size="small" icon="trash" :label="$t('%CJ')" :touch-area="{ left: buttonGap / 2 }" @click="modelValue = null" />
            </div>
        </template>
        <label class="image-input-box" :class="{square: isSquare, dark, dragging, 'auto-height': defaultMaxHeight ? false : showImage}" v-on="dropHandlers">
            <span v-if="modelValue ? !loading : (!required && placeholder)" class="icon sync" />

            <Spinner v-if="loading" />
            <ImageComponent v-else-if="modelValue === null && placeholder" :image="placeholder" :auto-height="true" :max-height="imageMaxHeight" />
            <span v-else-if="modelValue === null" class="icon upload" />
            <ImageComponent v-else :image="modelValue" :auto-height="true" :max-height="defaultMaxHeight ? 110 : imageMaxHeight" />
            <input type="file" class="file-upload" :accept="acceptedImages" @change="onChangeFile">
        </label>
    </STInputBox>
</template>

<script setup lang="ts">
import type { ImageFormat } from '#images/imageFormats.ts';
import { acceptedImages, useImageInput } from '#images/useImageInput.ts';
import type { Image, ResolutionRequest } from '@stamhoofd/structures';
import { computed } from 'vue';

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
        /** Suggested while cropping, instead of the general list */
        formats?: ImageFormat[] | null;
        placeholder?: Image | null;
        required?: boolean;
        dark?: boolean;
        isPrivate?: boolean;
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
        formats: null,
        placeholder: null,
        required: true,
        dark: false,
        isPrivate: false,
        // Keep undefined as a distinct value (see maxHeight docs above).
        maxHeight: undefined,
    },
);

const modelValue = defineModel<Image | null>({ default: null });

const { loading, errorBox, dragging, dropHandlers, onChangeFile, crop } = useImageInput({
    name: 'image_input',
    model: modelValue,
    resolutions: () => props.resolutions,
    formats: () => props.formats,
    isPrivate: () => props.isPrivate,
    validator: props.validator,
});

/** Between the buttons, in pixels. Their touch areas do not overlap, to not remove the image by accident. */
const buttonGap = 12;

const isSquare = computed(() => {
    if (props.resolutions === null) {
        return false;
    }
    return !!props.resolutions.every(r => r.width === r.height && r.width);
});

// Whether we are currently displaying an image (the uploaded value or the
// placeholder). In that case the box grows to fit the full-width image.
const showImage = computed(() => !loading.value && (modelValue.value !== null || props.placeholder !== null));

// When maxHeight is omitted (undefined), we cap the image at the default input
// height via CSS. An explicit null removes the cap; a number caps at that value.
const defaultMaxHeight = computed(() => props.maxHeight === undefined);
const imageMaxHeight = computed(() => (typeof props.maxHeight === 'number' ? props.maxHeight : null));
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
        @include color-on-background($color-primary);
    }

    &.dragging {
        border-color: $color-primary;
        background: $color-primary-background;
        color: $color-primary;
    }

    &:active {
        @include color-on-background($color-primary, (border-color, color));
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

    .file-upload {
        display: none;
    }

    .image-component {
        width: 100%;
        height: 100%;
        border-radius: $border-radius;
    }

    .icon.sync {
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

    &:hover {
        .icon.sync {
            opacity: 1;
        }
    }
}

</style>
