<template>
    <STButton v-if="model" v-tooltip="variant === 'icon' ? $t('Bijsnijden') : null" :variant="variant" icon="crop" class="only-icon-smartphone" :label="$t('Bijsnijden')" :loading="loading" @click="crop">
        {{ $t('Bijsnijden') }}
    </STButton>
</template>

<script lang="ts" setup>
import type { ImageFormat } from '#images/imageFormats.ts';
import { useImageErrorToast } from '#images/useImageErrorToast.ts';
import { useImageInput } from '#images/useImageInput.ts';
import type { Image, ResolutionRequest } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';

/** Crops an image that was uploaded with an UploadButton. */
const model = defineModel<Image | null>({ required: true });

const props = withDefaults(defineProps<{
    /** The same resolutions as the UploadButton */
    resolutions: ResolutionRequest[];
    /** The same formats as the UploadButton */
    formats?: ImageFormat[] | null;
    variant?: 'text' | 'icon';
}>(), {
    formats: null,
    variant: 'text',
});

const { loading, errorBox, crop } = useImageInput({ name: 'crop_image_button', model, resolutions: () => props.resolutions, formats: () => props.formats });
useImageErrorToast(errorBox);
</script>
