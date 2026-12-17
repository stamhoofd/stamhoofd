<template>
    <input
        ref="input"
        v-model="model"
        class="input st-input"
        :class="{ borderless: variant === 'borderless', error: invalid }"
        :type="type"
        :inputmode="inputmode"
        :placeholder="placeholder"
        :aria-label="label"
        :aria-invalid="invalid || undefined"
        :disabled="disabled"
    >
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';

withDefaults(defineProps<{
    /** Accessible name. Omit when a surrounding label element already names the field. */
    label?: string;
    placeholder?: string;
    /** Numbers use type text with inputmode numeric or decimal, like the existing number inputs. */
    type?: 'text' | 'search' | 'email' | 'tel' | 'url';
    /** Keyboard on touch devices. */
    inputmode?: 'text' | 'search' | 'email' | 'tel' | 'url' | 'numeric' | 'decimal';
    /** `borderless` for a field inside a surface that already draws the border, such as a menu. */
    variant?: 'default' | 'borderless';
    disabled?: boolean;
    /** Shows the error border. The parent shows the error message. A borderless field has no border to color, so the surface around it shows the error. */
    invalid?: boolean;
}>(), {
    label: undefined,
    placeholder: undefined,
    type: 'text',
    inputmode: undefined,
    variant: 'default',
    disabled: false,
    invalid: false,
});

const model = defineModel<string>({ default: '' });
const input = useTemplateRef('input');

defineExpose({
    focus: (options?: FocusOptions) => input.value?.focus(options),
});
</script>

<style lang="scss" scoped>
.st-input.borderless {
    padding-left: 0;
    padding-right: 0;
    border-color: transparent;
    background: transparent;
    box-shadow: none;

    &:hover,
    &:active,
    &:focus {
        border-color: transparent;
        outline: none;
        box-shadow: none;
    }
}
</style>
