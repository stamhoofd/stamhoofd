<template>
    <component :is="elementName" ref="root" class="upload-button" :class="{ dragging }">
        <LoadingButton :loading="loading">
            <slot>
                <div class="button text only-icon-smartphone">
                    <span class="icon camera" />
                    <span>{{ text || "Uploaden" }}</span>
                </div>
            </slot>
        </LoadingButton>
        <input type="file" class="file-upload" :accept="acceptedImages" @change="onChangeFile">
    </component>
</template>

<script lang="ts" setup>
import type { Validator } from '#errors/Validator.ts';
import type { ImageFormat } from '#images/imageFormats.ts';
import { useImageErrorToast } from '#images/useImageErrorToast.ts';
import { acceptedImages, useImageInput } from '#images/useImageInput.ts';
import type { Image, ResolutionRequest } from '@stamhoofd/structures';
import type { HTMLAttributes } from 'vue';
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';

import LoadingButton from '../navigation/LoadingButton.vue';

/** The user can crop the image before it is uploaded. Show a CropImageButton to crop it again. */
const model = defineModel<Image | null>({ default: null });

const props = withDefaults(defineProps<{
    elementName?: string;
    text?: string;
    /** The validator of the form that saves the image */
    validator?: Validator | null;
    resolutions?: ResolutionRequest[] | null;
    /** Suggested while cropping, instead of the general list */
    formats?: ImageFormat[] | null;
} & /* @vue-ignore */ Pick<HTMLAttributes, 'onMousedown'>>(), {
    elementName: 'label',
    text: '',
    validator: null,
    resolutions: null,
    formats: null,
});

const { loading, errorBox, dragging, dropHandlers, onChangeFile } = useImageInput({
    name: 'upload_button',
    model,
    resolutions: () => props.resolutions,
    formats: () => props.formats,
    validator: props.validator,
});
useImageErrorToast(errorBox);

// The whole label chooses a file, such as a list item around this button, so a file can be dropped on all of it
const root = useTemplateRef<HTMLElement>('root');
const listeners = new AbortController();
onMounted(() => {
    const label = root.value!.closest('label') ?? root.value!;
    for (const [name, handler] of Object.entries(dropHandlers)) {
        label.addEventListener(name, handler as EventListener, { signal: listeners.signal });
    }
});
onBeforeUnmount(() => listeners.abort());
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.upload-button {
    .file-upload {
        display: none;
    }

    &.dragging {
        border-radius: $border-radius;
        background: $color-primary-background;
        box-shadow: 0 0 0 5px $color-primary-background;
        color: $color-primary;
    }
}

</style>
