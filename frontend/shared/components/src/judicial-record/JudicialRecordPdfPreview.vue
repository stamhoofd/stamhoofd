<template>
    <div class="judicial-record-pdf-preview">
        <div class="judicial-record-pdf-preview-box">
            <!-- Most extracts are one page, and then there is nothing to page through -->
            <div v-if="pageCount > 1" class="judicial-record-pdf-preview-pages" :style="{ '--digits': pageCount.toString().length }">
                <button v-tooltip="$t('Vorige pagina')" class="button icon arrow-left" type="button" :disabled="pageNumber <= 1" :aria-label="$t('Vorige pagina')" @click="goToPage(pageNumber - 1)" />
                <span class="current">{{ pageNumber }}</span>
                <span>/</span>
                <span>{{ pageCount }}</span>
                <button v-tooltip="$t('Volgende pagina')" class="button icon arrow-right" type="button" :disabled="pageNumber >= pageCount" :aria-label="$t('Volgende pagina')" @click="goToPage(pageNumber + 1)" />
            </div>

            <PdfViewer ref="viewer" :data="data" horizontal @loaded="pageCount = $event.pageCount" @page="pageNumber = $event" @error="emit('error', $event)" @contextmenu="showMenu" />
        </div>
    </div>
</template>

<script setup lang="ts">
import PdfViewer from '@stamhoofd/frontend-pdf-viewer/PdfViewer.vue';
import { ref, useTemplateRef } from 'vue';
import { useKeyDown } from '../hooks/useKeyDown';
import type { ContextMenuItem } from '../overlays/ContextMenu';
import { ContextMenu } from '../overlays/ContextMenu';

const props = defineProps<{
    data: Uint8Array;
    /** What can be done with the file itself, in the menu of the viewer */
    fileMenuItems: ContextMenuItem[];
}>();

/** The parent offers another way to look at a document the viewer cannot draw. */
const emit = defineEmits<{
    (e: 'error', error: Error): void;
}>();

const viewer = useTemplateRef<InstanceType<typeof PdfViewer>>('viewer');
const pageCount = ref(0);
const pageNumber = ref(1);

function goToPage(number: number) {
    if (number >= 1 && number <= pageCount.value) {
        viewer.value?.goToPage(number);
    }
}

useKeyDown((key, { shift, ctrl, alt, meta }) => {
    if (shift || ctrl || alt || meta) {
        return false;
    }
    if (key === 'ArrowLeft' && pageNumber.value > 1) {
        goToPage(pageNumber.value - 1);
        return true;
    }
    if (key === 'ArrowRight' && pageNumber.value < pageCount.value) {
        goToPage(pageNumber.value + 1);
        return true;
    }
    return false;
});

function showMenu(event: MouseEvent) {
    // Selected text gets the menu of the browser, which can copy it
    if (window.getSelection()?.toString()) {
        return;
    }
    event.preventDefault();
    new ContextMenu([props.fileMenuItems]).show({ clickEvent: event }).catch(console.error);
}
</script>

<style lang="scss">
.judicial-record-pdf-preview-pages {
    display: grid;

    // Both numbers get a column as wide as the page count could be: the font has no tabular digits,
    // but 0 is its widest digit, so --digits × 1ch fits every number. The slash stays centered between
    // the arrows and nothing moves when the page changes.
    grid-template-columns: auto calc(var(--digits) * 1ch) auto calc(var(--digits) * 1ch) auto;
    justify-content: center;
    align-items: center;
    gap: 1px;
    white-space: nowrap;

    // The arrows are taller than their icons and leave enough room below them, so the page reads as
    // the one they turn
    height: 40px;

    > .button {
        // The hover background is wider than the arrow and would otherwise cover the numbers
        margin-inline: 4px;
    }

    > span {
        // Centered on the arrows by the height of the digits, not of the line, like the text of a button
        text-box: trim-both cap alphabetic;
    }

    > .current {
        text-align: right;
    }
}
</style>
