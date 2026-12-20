<template>
    <div ref="element" class="st-menu-field" @focusin="menu?.select(null)">
        <slot>
            <STInput
                v-model="model"
                :inputmode="inputmode"
                :placeholder="placeholder"
                :label="label"
                :invalid="invalid"
                enterkeyhint="done"
                autocomplete="off"
                data-testid="menu-field"
            />
        </slot>
    </div>
</template>

<script setup lang="ts">
import { onActivated, onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import STInput from '../inputs/STInput.vue';
import { useMenu } from './useMenu.ts';

defineProps<{
    /** Accessible name of the input, e.g. the name of the filter. */
    label?: string;
    placeholder?: string;
    /** Keyboard on touch devices. */
    inputmode?: 'text' | 'numeric' | 'decimal';
    /** Shows the error border, e.g. when the text is not a number. */
    invalid?: boolean;
}>();

defineSlots<{
    /** Replaces the text input, e.g. with a number or date input. STMenu uses arrow up and down in it to move to the options. */
    default?(): any;
}>();

const model = defineModel<string>({ default: '' });
const element = useTemplateRef('element');
const menu = useMenu();

// The inputs that take text. Checkboxes and the like have nothing to type or delete.
const textInputs = 'input:not([type=checkbox], [type=radio], [type=hidden], [type=range], [type=color]), textarea, [contenteditable]:not([contenteditable=false])';

function focus() {
    element.value?.querySelector<HTMLElement>(textInputs)?.focus({ preventScroll: true });
}

// A custom input, such as a date, can have several inputs. Checkboxes have no text to delete.
function isEmpty() {
    return [...element.value?.querySelectorAll<HTMLElement>(textInputs) ?? []].every((input) => {
        return input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? input.value === '' : !input.textContent;
    });
}

let unregister: ((hadFocus: boolean) => void) | null = null;
onMounted(() => {
    unregister = menu?.registerField({ focus, isEmpty }) ?? null;
    focus();
});
// Also when the view shows again after going back in a navigation controller
onActivated(focus);
onBeforeUnmount(() => {
    unregister?.(!!element.value?.contains(document.activeElement));
});

defineExpose({ focus });
</script>

<style lang="scss" scoped>
.st-menu-field {
    padding: 8px 8px 0;
}
</style>
