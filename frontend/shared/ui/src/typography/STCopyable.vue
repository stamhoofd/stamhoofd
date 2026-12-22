<template>
    <button type="button" class="st-copyable style-copyable" :class="{ copied }" @click="copy">
        <span ref="content" class="st-copyable-content"><slot /></span>
        <span class="st-copyable-hint">{{ hint }}</span>
        <span class="st-copyable-hint" aria-live="polite">{{ copied ? copiedText : '' }}</span>
    </button>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { onBeforeUnmount, ref, useTemplateRef } from 'vue';

const props = defineProps<{
    /** Text that is copied. Defaults to the visible text, with its line breaks. */
    value?: string | null;
}>();

const emit = defineEmits<{
    /** The text is on the clipboard. Use it for extra feedback, such as a tooltip. */
    copy: [text: string];
}>();

defineSlots<{
    /** The visible text. */
    default(): any;
}>();

const $t = useTranslate();
const hint = $t('%Ip');
const copiedText = $t('%a7');

const content = useTemplateRef<HTMLElement>('content');
const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

/** For browsers and pages without the clipboard API, such as a page that is not served over https. */
function copyWithSelection(text: string) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        textarea.remove();
    }
}

async function writeText(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return copyWithSelection(text);
    }
}

async function copy() {
    // Someone who selects a part of the text wants to copy that part
    if (window.getSelection()?.toString()) {
        return;
    }
    // innerText is the text as shown: with its line breaks and without the whitespace of the template
    const text = props.value ?? content.value?.innerText.trim() ?? '';
    if (!(await writeText(text))) {
        return;
    }
    copied.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
        copied.value = false;
    }, 1000);
    emit('copy', text);
}

onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-copyable {
    // Reset the button, so it looks like the text around it
    appearance: none;
    display: inline-block;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-align: inherit;
    text-transform: inherit;
    white-space: inherit;
    overflow-wrap: inherit;

    // Keeps the layers of the hover area below and above the text of this button only
    isolation: isolate;
    transition: color 0.2s;

    &:focus-visible {
        outline: 2px solid $color-primary;
        outline-offset: 4px;
        border-radius: 2px;
    }

    // Like dd.copied of .details-grid in @stamhoofd/scss
    &.copied {
        color: $color-primary;

        &::before {
            border-color: transparent;
            background: $color-primary-background;
            opacity: 1;
        }
    }
}

.st-copyable-hint {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
</style>
