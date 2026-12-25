<template>
    <span class="profile-picture-button">
        <button v-tooltip="label" type="button" :aria-label="label" :aria-busy="loading ? 'true' : undefined" data-testid="profile-picture-button" @click="onClick">
            <slot hover-icon="camera" :loading="loading" />
        </button>
        <input ref="fileInput" type="file" hidden accept="image/png, image/jpeg, image/svg+xml" @change="changedFile">
    </span>
</template>

<script setup lang="ts">
import { reportBrowserException } from '#errors/reportCaughtException';
import { useImageUpload } from '#hooks/useImageUpload.ts';
import { useImageEditor } from '#images/useImageEditor.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { SimpleError } from '@stamhoofd/common-errors';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Image } from '@stamhoofd/structures';
import { getProfilePictureResolutions } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { computed, ref, useTemplateRef } from 'vue';
import type { Validator } from '../errors/Validator';
import { useValidation } from '../errors/useValidation';

/** Makes the profile picture in the slot a button to choose and crop another one. */
const props = defineProps<{
    image: Image | null;
    /** Called while the editor is still open: when it fails, the user can try again without cropping again */
    save: (image: Image | null) => Promise<void> | void;
    /** With a picture, the button opens a menu to replace, crop or remove it. Without the menu it always asks for another picture. */
    menu?: boolean;
    /** The validator of the form that saves the picture */
    validator?: Validator | null;
}>();

defineSlots<{
    /** The thumbnail of the picture */
    default(props: { hoverIcon: string; loading: boolean }): unknown;
}>();

const resolutions = getProfilePictureResolutions;
const { upload } = useImageUpload({ resolutions, isPrivate: () => true });
const editor = useImageEditor({
    format: () => 1,
    resolutions,
    circle: () => true,
    upload,
    save: image => props.save(image),
});

const loading = ref(false);
const fileInput = useTemplateRef<HTMLInputElement>('fileInput');
const label = computed(() => props.image ? $t('Profielfoto wijzigen') : $t('Profielfoto toevoegen'));

if (props.validator) {
    // Saving would close the view, which cancels the upload
    useValidation(props.validator, () => {
        if (loading.value) {
            Toast.fromError(new SimpleError({
                code: 'uploading',
                message: 'Image is still uploading',
                human: $t('Wacht tot de afbeelding geüpload is en probeer daarna opnieuw'),
            })).show();
            return false;
        }
        return true;
    });
}

async function onClick(event: MouseEvent) {
    if (loading.value) {
        return;
    }
    const image = props.image;
    if (!image || !props.menu) {
        chooseFile();
        return;
    }
    await new ContextMenu([
        [
            new ContextMenuItem({ name: $t('Andere foto kiezen'), icon: 'camera', action: chooseFile }),
            new ContextMenuItem({ name: $t('Bijsnijden'), icon: 'crop', action: () => edit(() => editor.editImage(image)) }),
        ],
        [
            new ContextMenuItem({ name: $t('Foto verwijderen'), icon: 'trash', destructive: true, action: () => props.save(null) }),
        ],
    ]).show({ button: event.currentTarget as HTMLElement, yOffset: 5 });
}

function chooseFile() {
    fileInput.value?.click();
}

async function changedFile() {
    const file = fileInput.value?.files?.[0];
    if (!file || loading.value) {
        return;
    }
    await edit(() => editor.editFile(file));
    if (fileInput.value) {
        // Otherwise choosing the same file again does nothing
        fileInput.value.value = '';
    }
}

async function edit(run: () => Promise<Image | null>) {
    loading.value = true;
    try {
        await run();
    } catch (e) {
        reportBrowserException('browser.components.profile_picture_button', e);
        console.error(e);
        Toast.fromError(e).setHide(null).show();
    } finally {
        loading.value = false;
    }
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.profile-picture-button {
    display: block;
    flex: none;

    > button {
        display: block;
        border-radius: 50%;
        cursor: pointer;
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        transition: transform 0.2s;

        &:active {
            transform: scale(0.95);

            @media (prefers-reduced-motion: reduce) {
                transform: none;
            }
        }

        &:focus-visible {
            box-shadow: 0 0 0 2px $color-background, 0 0 0 4px $color-primary;
        }
    }
}
</style>
