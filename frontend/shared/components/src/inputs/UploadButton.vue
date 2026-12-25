<template>
    <component :is="elementName" class="upload-button">
        <LoadingButton :loading="uploading">
            <slot>
                <div class="button text only-icon-smartphone">
                    <span class="icon camera" />
                    <span>{{ text || "Uploaden" }}</span>
                </div>
            </slot>
        </LoadingButton>
        <input type="file" class="file-upload" accept="image/png, image/jpeg, image/svg+xml, image/webp" @change="changedFile">
    </component>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '#errors/reportCaughtException';
import type { Image } from '@stamhoofd/structures';
import { ResolutionRequest } from '@stamhoofd/structures';
import type { HTMLAttributes } from 'vue';
import { computed, ref } from 'vue';

import type { Validator } from '../errors/Validator';
import { useImageUpload } from '../hooks/useImageUpload.ts';
import type { ImageCropFormat } from '../images/useImageEditor.ts';
import { useImageEditor } from '../images/useImageEditor.ts';
import LoadingButton from '../navigation/LoadingButton.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

const model = defineModel<Image | null>({ default: null });

const props = withDefaults(defineProps<{
    elementName?: string;
    text?: string;
    validator?: Validator | null;
    resolutions?: ResolutionRequest[] | null;
    /** Lets the user crop the image before it is uploaded. Show a CropImageButton to crop it again. */
    cropFormat?: ImageCropFormat;
} & /* @vue-ignore */ Pick<HTMLAttributes, 'onMousedown'>>(), {
    elementName: 'label',
    text: '',
    validator: null,
    resolutions: null,
    cropFormat: undefined,
});

const requestedResolutions = computed(() => props.resolutions ?? [ResolutionRequest.create({ height: 720 })]);
const { upload } = useImageUpload({ resolutions: () => requestedResolutions.value });
const editor = useImageEditor({ format: () => props.cropFormat, resolutions: () => requestedResolutions.value, upload });

const uploading = ref(false);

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

    uploading.value = true;

    try {
        model.value = await editor.editFile(file) ?? model.value;
    } catch (e) {
        reportBrowserException('browser.components.upload_button', e);
        console.error(e);
        Toast.fromError(e).setHide(null).show();
    } finally {
        uploading.value = false;

        // Clear selection
        target.value = '';
    }
}
</script>

<style lang="scss">

.upload-button {
    .file-upload {
        display: none;
    }
}

</style>
