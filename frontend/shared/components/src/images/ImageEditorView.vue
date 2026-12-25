<template>
    <SaveView class="image-editor-view" :title="$t('Afbeelding bijsnijden')" show-title fill add-extra-cancel :hide-bars="cropper?.moving" :background-photo="background" :save-text="$t('%bt')" :disabled="!crop" :loading="saving" @save="saveCrop">
        <!-- On a phone, two fingers zoom -->
        <template v-if="!isMobile && !isPhone" #navigation-buttons>
            <STButton v-tooltip="$t('Uitzoomen')" variant="icon" icon="zoom-out" :label="$t('Uitzoomen')" :disabled="!cropper?.canZoomOut" @click="cropper?.zoomOut()" />
            <STButton v-tooltip="$t('Inzoomen')" variant="icon" icon="zoom-in" :label="$t('Inzoomen')" :disabled="!cropper?.canZoomIn" @click="cropper?.zoomIn()" />
        </template>

        <div v-if="errorBox" class="image-editor-error">
            <STErrorsDefault :error-box="errorBox" />
        </div>
        <STImageCropper ref="cropper" v-model="crop" class="image-editor-cropper" :src="src" :aspect-ratio="aspectRatio" :shape="circle ? 'circle' : 'rectangle'" :max-zoom="maxZoom" :inert="saving" />
    </SaveView>
</template>

<script setup lang="ts">
import { reportBrowserException } from '#errors/reportCaughtException';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import SaveView from '#navigation/SaveView.vue';
import { usePop } from '@stamhoofd/browser-navigation';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import type { ImageCrop } from '@stamhoofd/ui/inputs/imageCrop.ts';
import STImageCropper from '@stamhoofd/ui/inputs/STImageCropper.vue';
import { useIsMobile, useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { onBeforeUnmount, ref, useTemplateRef } from 'vue';

/**
 * Lets the user choose which part of a photo to keep. Open it with useImageEditor.
 */
const props = defineProps<{
    /** Url of the photo */
    src: string;
    /** Url of a tiny version of the photo, for the blurred background */
    background: string;
    /** Width divided by height. Null: the user chooses the format. */
    aspectRatio: number | null;
    circle: boolean;
    maxZoom: number;
    initialCrop: ImageCrop | null;
    /** The view closes when this is done, and stays open when it fails */
    save: (crop: ImageCrop) => Promise<void>;
    /** The view is closed, also after saving */
    onClose: () => void;
}>();

const isMobile = useIsMobile();
const isPhone = useIsPhone();
const pop = usePop();
const cropper = useTemplateRef('cropper');
const crop = ref<ImageCrop | null>(props.initialCrop);
const saving = ref(false);
const errorBox = ref<ErrorBox | null>(null);
let closed = false;

async function saveCrop() {
    if (saving.value || !crop.value) {
        return;
    }
    saving.value = true;
    errorBox.value = null;
    try {
        await props.save(crop.value);
        if (!closed) {
            await pop({ force: true });
        }
    } catch (e) {
        if (!closed) {
            reportBrowserException('browser.components.image_editor', e);
            console.error(e);
            errorBox.value = new ErrorBox(e);
        }
    } finally {
        saving.value = false;
    }
}

onBeforeUnmount(() => {
    closed = true;
    props.onClose();
});
</script>

<style lang="scss">
// Not scoped: SaveView puts the class on an element inside its root
.image-editor-view {
    --st-sheet-width: min(900px, 100vw - 40px);
}
</style>

<style lang="scss" scoped>
// A sheet is as high as its content, and the cropper has no height of its own. With the bars, the sheet is 900 by 720 pixels (5:4).
.sheet .image-editor-cropper {
    height: min(611px, var(--vh, 1vh) * 100 - 200px);
}

// The view has no padding of its own, and the photo continues behind it
.image-editor-error {
    position: relative;
    z-index: 1;
    padding: 10px 24px 0;
}
</style>
