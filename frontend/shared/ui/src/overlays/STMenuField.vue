<template>
    <div ref="element" class="st-menu-field" @focusin="menu?.select(null)">
        <slot>
            <input
                v-model="model"
                class="input"
                type="text"
                :inputmode="inputmode"
                :placeholder="placeholder"
                :aria-label="label"
                enterkeyhint="done"
                autocomplete="off"
                data-testid="menu-field"
            >
        </slot>
    </div>
</template>

<script setup lang="ts">
import { onActivated, onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { useMenu } from './useMenu.ts';

defineProps<{
    /** Accessible name of the input, e.g. the name of the filter. */
    label?: string;
    placeholder?: string;
    /** Keyboard on touch devices. */
    inputmode?: 'text' | 'numeric' | 'decimal';
}>();

defineSlots<{
    /** Replaces the text input, e.g. with a number or date input. STMenu uses arrow up and down in it to move to the options. */
    default?(): any;
}>();

const model = defineModel<string>({ default: '' });
const element = useTemplateRef('element');
const menu = useMenu();

function focus() {
    element.value?.querySelector<HTMLElement>('input, textarea, [contenteditable]')?.focus({ preventScroll: true });
}

let unregister: ((hadFocus: boolean) => void) | null = null;
onMounted(() => {
    unregister = menu?.registerField({ focus }) ?? null;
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
    padding: 8px 8px 4px;

    > .input {
        width: 100%;
    }
}
</style>
