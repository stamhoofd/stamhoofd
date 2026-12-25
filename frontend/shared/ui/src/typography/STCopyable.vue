<template>
    <button type="button" class="st-copyable style-copyable" :class="{ copied }" :data-show-icon="showIcon ? '' : undefined" @click="copy">
        <span ref="content" class="st-copyable-content"><slot /></span>
        <STIcon v-if="showIcon" class="st-copyable-icon" :name="copied ? 'success' : 'copy'" size="small" />
        <span class="st-copyable-hint">{{ hint }}</span>
        <span class="st-copyable-hint" aria-live="polite">{{ copied ? copiedText : '' }}</span>
    </button>
</template>

<script setup lang="ts">
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { onBeforeUnmount, ref, useTemplateRef } from 'vue';
import STIcon from './STIcon.vue';

const props = defineProps<{
    /** Text that is copied. Defaults to the visible text, with its line breaks. */
    value?: string | null;
    /** Shows an icon after the text: always on a touch screen, and while hovering or focusing with a mouse. */
    showIcon?: boolean;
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
let unmounted = false;

/** For browsers and pages without the clipboard API, such as a page that is not served over https. */
function copyWithSelection(text: string) {
    const focused = document.activeElement;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(0, text.length);
    try {
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        textarea.remove();
        if (focused instanceof HTMLElement) {
            focused.focus({ preventScroll: true });
        }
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

/**
 * The text as shown: with the line breaks of a <br> and without the whitespace of the template. Not innerText, which
 * also applies text-transform.
 */
function visibleText(element: HTMLElement) {
    const lineBreak = '\u0000';
    const clone = element.cloneNode(true) as HTMLElement;
    for (const br of clone.querySelectorAll('br')) {
        br.replaceWith(lineBreak);
    }
    let text = clone.textContent ?? '';
    if (!getComputedStyle(element).whiteSpace.startsWith('pre') && getComputedStyle(element).whiteSpace !== 'break-spaces') {
        text = text.replace(/\s+/g, ' ');
    }
    return text.split(lineBreak).map(line => line.trim()).join('\n').trim();
}

async function copy() {
    const text = props.value ?? (content.value ? visibleText(content.value) : '');
    if (!text || !(await writeText(text)) || unmounted) {
        return;
    }
    copied.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
        copied.value = false;
    }, 1000);
    emit('copy', text);
}

onBeforeUnmount(() => {
    unmounted = true;
    clearTimeout(timer);
});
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
        @include focus-outline;
        outline-offset: 4px;
        border-radius: 2px;
    }

    &.copied {
        color: $color-primary;

        &::before {
            border-color: transparent;
            background: $color-primary-background;
            opacity: 1;
        }
    }
}

// The icon follows the first line, which also lines up with a label next to it
.st-copyable[data-show-icon] {
    display: inline-flex;
    gap: 6px;
    max-width: 100%;
}

.st-copyable[data-show-icon] > .st-copyable-content {
    align-self: baseline;
    min-width: 0;
}

.st-copyable-icon {
    align-self: flex-start;
    // Centered on the first line
    margin-top: calc((1lh - 16px) / 2 - 2px);
    color: $color-gray-text;

    // Always takes its room, so the text does not move
    @media (hover: hover) {
        opacity: 0;
        transition: opacity 0.1s;
    }
}

.st-copyable:is(:hover, :focus-visible, .copied) .st-copyable-icon {
    opacity: 1;
}

.st-copyable.copied .st-copyable-icon {
    color: inherit;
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
