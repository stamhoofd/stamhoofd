<template>
    <span class="profile-picture-button">
        <button v-tooltip="label" type="button" :aria-label="label" :aria-busy="loading ? 'true' : undefined" :class="{ dragging }" data-testid="profile-picture-button" @click="onClick" v-on="dropHandlers">
            <slot hover-icon="camera" :loading="loading" />
        </button>
        <input ref="fileInput" type="file" hidden :accept="acceptedImages" @change="onChangeFile">
    </span>
</template>

<script setup lang="ts">
import { useImageErrorToast } from '#images/useImageErrorToast.ts';
import { acceptedImages, useImageInput } from '#images/useImageInput.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { Image } from '@stamhoofd/structures';
import { getProfilePictureResolutions } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { computed, toRef, useTemplateRef } from 'vue';
import type { Validator } from '../errors/Validator';

/** Makes the profile picture in the slot a button to choose and crop another one. */
const props = defineProps<{
    image: Image | null;
    /** Called while the editor is still open: when it fails, the user can try again without cropping again */
    save: (image: Image | null) => Promise<void> | void;
    /** With a picture, the button opens a menu to replace, crop or remove it. Without the menu it always asks for another picture. */
    menu?: boolean;
    /** Extra items in the menu, between changing and removing the picture */
    menuItems?: ContextMenuItem[];
    /** The validator of the form that saves the picture */
    validator?: Validator | null;
}>();

defineSlots<{
    /** The thumbnail of the picture */
    default(props: { hoverIcon: string; loading: boolean }): unknown;
}>();

const { loading, errorBox, dragging, dropHandlers, onChangeFile, crop } = useImageInput({
    name: 'profile_picture_button',
    model: toRef(() => props.image),
    resolutions: getProfilePictureResolutions,
    isPrivate: () => true,
    validator: props.validator,
    aspectRatio: 1,
    circle: true,
    save: image => props.save(image),
});
useImageErrorToast(errorBox);

const fileInput = useTemplateRef<HTMLInputElement>('fileInput');
const label = computed(() => props.image ? $t('%aK4') : $t('%aHs'));

async function onClick(event: MouseEvent) {
    if (loading.value) {
        return;
    }
    const image = props.image;
    if (!image || !props.menu) {
        chooseFile();
        return;
    }
    await createMenu().show({ button: event.currentTarget as HTMLElement, yOffset: 5 });
}

function createMenu() {
    return new ContextMenu([
        [
            new ContextMenuItem({ name: $t('%aRT'), icon: 'camera', action: chooseFile }),
            new ContextMenuItem({ name: $t('%aHG'), icon: 'crop', action: crop }),
        ],
        props.menuItems ?? [],
        [
            new ContextMenuItem({ name: $t('%aNg'), icon: 'trash', destructive: true, action: remove }),
        ],
    ]);
}

async function remove() {
    try {
        await props.save(null);
    } catch (error) {
        Toast.fromError(error).show();
    }
}

function chooseFile() {
    fileInput.value?.click();
}

defineExpose({
    /** For the menu of the view around the picture */
    chooseFile,
    createMenu,
});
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

        &.dragging,
        &:focus-visible {
            @include color-on-background($color-primary, --ring-color);
            box-shadow: 0 0 0 2px $color-background, 0 0 0 4px var(--ring-color);
        }
    }
}
</style>
