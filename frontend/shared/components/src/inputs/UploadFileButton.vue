<template>
    <component :is="elementName" class="upload-button">
        <LoadingButton :loading="uploading">
            <slot>
                <div class="button text only-icon-smartphone">
                    <span class="icon attachment" />
                    <span>{{ text || "Uploaden" }}</span>
                </div>
            </slot>
        </LoadingButton>
        <input type="file" class="file-upload" :accept="accept" @change="changedFile">
    </component>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { File, supportedFileTypes } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { ref } from 'vue';

import { useContext } from '../hooks/useContext.ts';
import LoadingButton from '../navigation/LoadingButton.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

const props = withDefaults(defineProps<{
    elementName?: string;
    text?: string;
    accept?: string;
    isPrivate?: boolean;
    maxSize?: number;
}>(), {
    elementName: 'label',
    text: '',
    // Default to everything the server accepts, so the file picker never offers a file we'll refuse
    accept: supportedFileTypes.acceptAttribute,
    isPrivate: false,
    maxSize: 20 * 1024 * 1024,
});

const emit = defineEmits<{
    (e: 'change', file: File): void;
}>();

const context = useContext();
const owner = useRequestOwner();

const uploading = ref(false);

function changedFile(event: Event) {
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
    Request.cancelAll(owner);

    const file = target.files[0];

    if (file.size > props.maxSize) {
        // Rounded down, so the message never states a limit above the real one
        const megabytes = Math.floor(props.maxSize / 1024 / 1024 * 10) / 10;
        const error = new SimpleError({
            code: 'file_too_large',
            message: 'File too large',
            human: $t('De bestandsgrootte is te groot. Het bestand mag maximaal {size} groot zijn.', {
                size: Formatter.float(megabytes, { maximumFractionDigits: 1 }) + ' MB',
            }),
        });
        Toast.fromError(error).setHide(null).show();

        // Clear the selection, so choosing the same file again gives the message again
        target.value = '';
        return;
    }

    const formData = new FormData();
    formData.append('file', file);

    uploading.value = true;

    context.value.authenticatedServer
        .request({
            method: 'POST',
            path: '/upload-file',
            body: formData,
            decoder: File as Decoder<File>,
            timeout: 5 * 60 * 1000,
            shouldRetry: false,
            owner,
            query: {
                private: props.isPrivate ? true : undefined,
            },
        })
        .then((response) => {
            emit('change', response.data);
        })
        .catch((e) => {
            reportBrowserException('browser.components.upload_file_button', e);
            console.error(e);
            Toast.fromError(e).setHide(null).show();
        })
        .finally(() => {
            uploading.value = false;

            // Clear selection
            target.value = '';
        });
}
</script>

<style lang="scss">

.upload-button {
    .file-upload {
        display: none;
    }

    .loading-button {
        display: block;
    }
}

</style>
