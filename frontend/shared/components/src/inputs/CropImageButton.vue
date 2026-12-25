<template>
    <STButton v-if="model" variant="text" icon="crop" class="only-icon-smartphone" :label="$t('Bijsnijden')" :loading="loading" @click="crop(model)">
        {{ $t('Bijsnijden') }}
    </STButton>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '#errors/reportCaughtException';
import { useImageUpload } from '#hooks/useImageUpload.ts';
import type { ImageCropFormat } from '#images/useImageEditor.ts';
import { useImageEditor } from '#images/useImageEditor.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Image, ResolutionRequest } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { ref } from 'vue';

/** Crops an image that was uploaded with an UploadButton. */
const model = defineModel<Image | null>({ required: true });

const props = defineProps<{
    format: ImageCropFormat;
    /** The same resolutions as the UploadButton */
    resolutions: ResolutionRequest[];
}>();

const { upload } = useImageUpload({ resolutions: () => props.resolutions });
const editor = useImageEditor({ format: () => props.format, resolutions: () => props.resolutions, upload });
const loading = ref(false);

async function crop(image: Image) {
    if (loading.value) {
        return;
    }
    loading.value = true;
    try {
        model.value = await editor.editImage(image) ?? model.value;
    } catch (e) {
        reportBrowserException('browser.components.crop_image_button', e);
        console.error(e);
        Toast.fromError(e).setHide(null).show();
    } finally {
        loading.value = false;
    }
}
</script>
