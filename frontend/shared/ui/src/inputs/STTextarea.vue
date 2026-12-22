<template>
    <textarea
        ref="textarea"
        v-model="model"
        class="input st-textarea"
        :class="{ small: size === 'small', large: size === 'large', error: invalid }"
        :placeholder="placeholder"
        :aria-label="label"
        :aria-invalid="invalid || undefined"
        :disabled="disabled"
    />
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';

withDefaults(defineProps<{
    /** Accessible name. Omit when a surrounding label element already names the field. */
    label?: string;
    placeholder?: string;
    /** Height of the field: 3 lines (`small`), 4 lines (`medium`) or 8 lines (`large`). Longer text scrolls. */
    size?: 'small' | 'medium' | 'large';
    disabled?: boolean;
    /** Shows the error border. The parent shows the error message. */
    invalid?: boolean;
}>(), {
    label: undefined,
    placeholder: undefined,
    size: 'medium',
    disabled: false,
    invalid: false,
});

const model = defineModel<string>({ default: '' });
const textarea = useTemplateRef('textarea');

defineExpose({
    focus: (options?: FocusOptions) => textarea.value?.focus(options),
});
</script>
