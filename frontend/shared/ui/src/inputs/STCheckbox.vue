<template>
    <div>
        <label
            ref="label"
            :class="{'checkbox': !onlyLine, 'checkbox-line': onlyLine, manual, 'with-text': !!$slots.default }"
            :data-size="size"
            :data-pressed="pressed || ownPressed ? '' : undefined"
            :data-testid="dataTestid"
            @click="handleClick"
            @pointerdown="onPointerdown"
        >
            <input
                :id="id"
                type="checkbox"
                :checked="model"
                :disabled="disabled"
                :tabindex="manual ? -1 : undefined"
                :indeterminate.prop="indeterminate"
                :aria-disabled="manual || undefined"
                :aria-label="ariaLabel || (hasLabelText ? undefined : name || defaultLabel)"
                @change="handleChange"
            >
            <div>
                <div>
                    <svg width="10" height="9" viewBox="0 0 10 9" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path
                            d="M1 4L4 8L9 1"
                            stroke="white"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        />
                    </svg>
                </div>
                <div><slot /></div>
            </div>
        </label>
    </div>
</template>

<script lang="ts" setup>
import { useTranslate } from '@stamhoofd/web-environment/Translate';
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { usePressed } from '../hooks/usePressed.ts';
import { checkboxProps } from './checkboxProps';

const $t = useTranslate();
const defaultLabel = $t('%jc');
const model = defineModel<boolean>({ default: false });

const props = defineProps({
    ...checkboxProps,
    /** Shows the box pressed, e.g. while a finger is on the row around it. */
    pressed: Boolean,
});

// Also without the touch listener of an app, which iOS Safari needs to apply .checkbox:active
const { pressed: ownPressed, onPointerdown } = usePressed(() => !props.disabled && !props.manual);

const slots = defineSlots<{
    /** Visible label next to the check mark. */
    default?(): unknown;
}>();

// A list row can supply its label after mount. An empty selection column still needs a fallback.
const label = useTemplateRef<HTMLLabelElement>('label');
const hasLabelText = ref(!!slots.default);
let observer: MutationObserver | undefined;
let observingAncestors = false;

function containsLabelText(node: Node): boolean {
    if (!node.textContent?.trim()) {
        return false;
    }
    if (node.nodeType === Node.TEXT_NODE) {
        return !!node.parentElement && getComputedStyle(node.parentElement).visibility === 'visible';
    }
    return node instanceof Element
        && node.getAttribute('aria-hidden') !== 'true'
        && getComputedStyle(node).display !== 'none'
        && Array.from(node.childNodes).some(containsLabelText);
}

function getLabel() {
    return label.value?.parentElement?.closest('label') ?? label.value;
}

function updateLabel() {
    const outer = getLabel();
    if (!outer) {
        return;
    }
    hasLabelText.value = containsLabelText(outer);

    // A parent class can hide only the text, even when the label stays visible.
    const needsAncestors = !!outer.textContent?.trim();
    if (!observer || needsAncestors !== observingAncestors) {
        observingAncestors = needsAncestors;
        observeLabel(outer);
    }
}

function observeLabel(outer: HTMLElement) {
    observer?.disconnect();
    observer ??= new MutationObserver(updateLabel);
    observer.observe(outer, {
        childList: true,
        characterData: true,
        subtree: true,
        attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
    });
    if (observingAncestors) {
        for (let parent = outer.parentElement; parent; parent = parent.parentElement) {
            observer.observe(parent, { attributeFilter: ['class', 'style', 'hidden'] });
        }
    }
}

onMounted(() => {
    // A media query can hide the label text without changing the DOM.
    window.addEventListener('resize', updateLabel);
    updateLabel();
});

onBeforeUnmount(() => {
    window.removeEventListener('resize', updateLabel);
    observer?.disconnect();
});

async function handleChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    model.value = input.checked;

    // The browser clears indeterminate on activation, even if the parent rejects the change.
    await nextTick();
    syncInput(input);
}

function syncInput(input: HTMLInputElement) {
    input.checked = model.value;
    input.indeterminate = props.indeterminate;
}

function handleClick(e: MouseEvent) {
    const input = e.target;
    if (input instanceof HTMLInputElement && input.parentElement === label.value) {
        // A parent can update the model and cancel the click. The browser then rolls
        // back the native activation after Vue has rendered, without firing change.
        requestAnimationFrame(() => {
            if (e.defaultPrevented) {
                syncInput(input);
            }
        });
    }

    if (props.manual || e.shiftKey || e.ctrlKey || e.metaKey) {
        e.preventDefault(); // prevent text-selection behavior
    }
}
</script>

<style scoped lang="scss">
    @use '@stamhoofd/scss/base/variables' as *;

    .checkbox,
    .checkbox-line {
        position: relative;
    }

    .checkbox.with-text > input {
        top: 10px;
    }

    .checkbox > input,
    .checkbox-line > input {
        display: block;
        position: absolute;
        top: 0;
        left: 0;
        z-index: 1;
        margin: 0;
        width: 18px;
        height: 18px;
        opacity: 0;

        &:disabled {
            pointer-events: none;
        }

        // Primary focus ring, like STTableRow and STTableGroupHeader
        &:focus-visible + div > div:first-child {
            outline: 2px solid $color-primary;
            outline-offset: 2px;
        }
    }

    // Like .checkbox:active in @stamhoofd/scss/components/checkbox.scss
    .checkbox[data-pressed] > input:not(:disabled) + div > div:first-child {
        transform: scale(0.8, 0.8);
    }

    .checkbox-line.manual,
    .checkbox.manual {
        pointer-events: none;
    }

    // The 18 px size and 5 px radius come from @stamhoofd/scss/components/checkbox.scss
    .checkbox {
        > input {
            width: var(--st-checkbox-size, 18px);
            height: var(--st-checkbox-size, 18px);
        }

        > div > div:first-child {
            width: var(--st-checkbox-size, 18px);
            height: var(--st-checkbox-size, 18px);
            flex-basis: var(--st-checkbox-size, 18px);
            border-radius: var(--st-checkbox-radius, 5px);
        }

        &[data-size='small'] {
            --st-checkbox-size: 16px;
            --st-checkbox-radius: 4px;
        }

        // Larger on touch screens, so the state is easy to see and hit under a finger
        @media (pointer: coarse) {
            --st-checkbox-size: 22px;
            --st-checkbox-radius: 6px;

            &[data-size='small'] {
                --st-checkbox-size: 20px;
                --st-checkbox-radius: 5px;
            }

            > div > div:first-child > svg {
                width: 12px;
                height: auto;
            }

            // Moves the label down by half the 4px growth, so its first line sits as it does next to the default box, like STRadio
            &.with-text > div > div:last-child {
                padding-top: 2px;
            }
        }
    }
</style>
