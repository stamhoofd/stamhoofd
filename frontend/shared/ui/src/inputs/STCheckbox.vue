<template>
    <div>
        <label ref="label" :class="{'checkbox': !onlyLine, 'checkbox-line': onlyLine, manual, 'with-text': hasDefaultSlot }" :data-testid="dataTestid" @click="handleClick">
            <input
                type="checkbox"
                :checked="model"
                :disabled="disabled"
                :tabindex="manual ? -1 : undefined"
                :indeterminate.prop="indeterminate"
                :aria-disabled="manual || undefined"
                :aria-label="ariaLabel || (hasDefaultSlot || hasOuterLabelText ? undefined : name || defaultLabel)"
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
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';

const $t = useTranslate();
const defaultLabel = $t('%jc');
const model = defineModel<boolean>({ default: false });

const props = withDefaults(defineProps<{
    /** Accessible name for a checkbox without visible text. */
    ariaLabel?: string;
    /** Legacy fallback for an unlabelled checkbox. */
    name?: string;
    /** Show just the check mark without its box. */
    onlyLine?: boolean;
    disabled?: boolean;
    /** The parent handles selection. */
    manual?: boolean;
    /** Show a mixed selection independently of the model. */
    indeterminate?: boolean;
    dataTestid?: string;
}>(), {
    name: '',
    onlyLine: false,
    disabled: false,
    manual: false,
    indeterminate: false,
    dataTestid: 'checkbox',
});

const slots = defineSlots<{
    /** Visible label next to the check mark. */
    default?(): unknown;
}>();
const hasDefaultSlot = computed(() => !!slots.default);

// A list row can supply its label after mount. An empty selection column still needs a fallback.
const label = useTemplateRef<HTMLLabelElement>('label');
const hasOuterLabelText = ref(false);
let observer: MutationObserver | undefined;

onMounted(() => {
    const outer = label.value?.parentElement?.closest('label');
    if (!outer) {
        return;
    }
    const updateLabel = () => {
        hasOuterLabelText.value = !!outer.textContent?.trim();
    };
    updateLabel();
    observer = new MutationObserver(updateLabel);
    observer.observe(outer, { childList: true, characterData: true, subtree: true });
});

onBeforeUnmount(() => observer?.disconnect());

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

        &:focus-visible + div > div:first-child {
            outline: 2px solid currentColor;
            outline-offset: 2px;
        }
    }

    // The row button owns keyboard focus. A regular label can still handle pointer clicks.
    button .checkbox > input,
    button .checkbox-line > input {
        display: none;
    }

    button .checkbox-line,
    .checkbox-line.manual,
    .checkbox.manual {
        pointer-events: none;
    }
</style>
