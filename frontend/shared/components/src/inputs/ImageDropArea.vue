<template>
    <div class="image-drop-area-container">
        <label
            class="image-drop-area"
            :class="{ dragging, 'has-image': !!modelValue }"
            data-testid="image-drop-area"
            v-on="dropHandlers"
        >
            <input type="file" class="file-upload" :accept="acceptedImages" @change="onChangeFile">

            <template v-if="modelValue">
                <ImageComponent :image="modelValue" :auto-height="true" :max-height="maxHeight" />
                <div class="actions">
                    <button class="button text" type="button" data-testid="image-drop-area-crop" @click.prevent.stop="crop">
                        <span class="icon crop" />
                        <span>{{ $t('Bijsnijden') }}</span>
                    </button>
                    <span class="button text">
                        <span class="icon sync" />
                        <span>{{ $t('%He') }}</span>
                    </span>
                    <button class="button text error" type="button" data-testid="image-drop-area-delete" @click.prevent.stop="modelValue = null">
                        <span class="icon trash" />
                        <span>{{ $t('%CJ') }}</span>
                    </button>
                </div>
            </template>
            <div v-else class="empty">
                <span class="icon image" />
                <h3 class="style-title-list">
                    {{ title }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%a09') }}
                </p>
                <p v-if="description" class="style-description-small">
                    {{ description }}
                </p>
            </div>

            <div v-if="loading" class="uploading">
                <Spinner />
            </div>
        </label>
        <STErrorsDefault :error-box="errorBox" />
    </div>
</template>

<script setup lang="ts">
import type { Validator } from '#errors/Validator.ts';
import type { ImageFormat } from '#images/imageFormats.ts';
import { acceptedImages, useImageInput } from '#images/useImageInput.ts';
import type { Image, ResolutionRequest } from '@stamhoofd/structures';

import STErrorsDefault from '../errors/STErrorsDefault.vue';
import Spinner from '../Spinner.vue';
import ImageComponent from '../views/ImageComponent.vue';

const props = withDefaults(
    defineProps<{
        title: string;
        description?: string;
        validator?: Validator | null;
        resolutions?: ResolutionRequest[] | null;
        /** Suggested while cropping, instead of the general list */
        formats?: ImageFormat[] | null;
        maxHeight?: number | null;
        isPrivate?: boolean;
    }>(), {
        description: '',
        validator: null,
        resolutions: null,
        formats: null,
        maxHeight: 300,
        isPrivate: false,
    },
);

const modelValue = defineModel<Image | null>({ default: null });

const { loading, errorBox, dragging, dropHandlers, onChangeFile, crop } = useImageInput({
    name: 'image_drop_area',
    model: modelValue,
    resolutions: () => props.resolutions,
    formats: () => props.formats,
    isPrivate: () => props.isPrivate,
    validator: props.validator,
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.image-drop-area-container {
    padding-bottom: 20px;
}

.image-drop-area {
    position: relative;
    display: block;
    border-radius: $border-radius;
    cursor: pointer;
    overflow: hidden;
    -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
    touch-action: manipulation;

    .file-upload {
        display: none;
    }

    &:not(.has-image) {
        border: $border-width solid $color-border;
        background: $color-background-shade;
        transition: border-color 0.2s, background-color 0.2s;

        &:hover {
            border-color: $color-primary-gray-light;
        }
    }

    &.dragging {
        @include colored-surface;

        border-color: $color-primary;
        background: $color-primary-background;

        &.has-image {
            outline: 2px solid $color-primary;
            outline-offset: -2px;
        }
    }

    > .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-height: 180px;
        padding: 20px;
        box-sizing: border-box;
        text-align: center;

        > .icon {
            color: $color-gray-5;
            margin-bottom: 4px;
        }
    }

    &:hover > .empty > .icon, &.dragging > .empty > .icon {
        @include color-on-background($color-primary);
    }

    // Always fill the full width like the webshop does, crop when the photo exceeds maxHeight
    .image-component {
        width: 100%;

        img {
            object-fit: cover;
        }
    }

    > .actions {
        position: absolute;
        left: 10px;
        right: 10px;
        bottom: 10px;
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        align-items: center;
        gap: 8px;
        opacity: 0;
        transition: opacity 0.2s;

        @media (hover: none) {
            opacity: 1;
        }

        // White underlay so the text buttons stay readable on top of any photo
        > .button {
            box-sizing: border-box;
            height: 34px;
            line-height: 1;
            padding: 0 12px;
            background: $color-background;
            border-radius: $border-radius;
            transition: background-color 0.2s, color 0.2s;

            @media (hover: hover) {
                &:hover {
                    opacity: 1;
                    background: $color-background-shade;
                }
            }
        }
    }

    &:hover > .actions, &:focus-within > .actions {
        opacity: 1;
    }

    > .uploading {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: $color-background;
        opacity: 0.8;
    }
}
</style>
