<template>
    <STNumberInput ref="input" v-bind="numberProps" v-model="numberModel" :suffix="currency" :fraction-digits="4" :round-fraction-digits="2">
        <template v-if="$slots.right" #right>
            <slot name="right" />
        </template>
    </STNumberInput>
</template>

<script lang="ts" setup generic="T extends number | null">
import type { Ref } from 'vue';
import { computed, useTemplateRef } from 'vue';
import STNumberInput from './STNumberInput.vue';

const props = withDefaults(defineProps<{
    /** Smallest allowed price, in 1/10,000 euro (1 euro is 10000). */
    min?: number | null;
    /** Largest allowed price, in 1/10,000 euro (1 euro is 10000). */
    max?: number | null;
    placeholder?: string;
    /** Text after the amount. Defaults to the untranslated "euro" of the legacy price inputs. */
    currency?: string;
    disabled?: boolean;
    /** An empty field sets the model to `min` (or 0) instead of null. */
    required?: boolean;
    /** Corrects an out of range or invalid amount when the field loses focus, and a missing required amount when it mounts. */
    autoFix?: boolean;
    /** Accessible name. Omit when a surrounding label element already names the field. */
    label?: string;
    /** Shows the error border, e.g. when the parent rejects the value. Out of range or invalid text always shows it. */
    invalid?: boolean;
    /** Leaves arrow up and down to the parent instead of stepping 1 euro, e.g. in an `STMenu` that moves to its options. */
    ignoreArrowKeys?: boolean;
}>(), {
    min: null,
    max: null,
    placeholder: '',
    currency: 'euro',
    disabled: false,
    required: true,
    autoFix: true,
    label: undefined,
    invalid: false,
    ignoreArrowKeys: false,
});

defineSlots<{
    /** Content at the right of the field, e.g. a button. */
    right?(): any;
}>();

/** Price in 1/10,000 euro, like `Formatter.price`. */
const model = defineModel<T>('modelValue', {
    required: true,
});
// Only becomes null when the field is not required, and then T includes null
const numberModel = model as Ref<number | null>;

// Everything except currency, which becomes the suffix
const numberProps = computed(() => ({
    min: props.min,
    max: props.max,
    placeholder: props.placeholder,
    disabled: props.disabled,
    required: props.required,
    autoFix: props.autoFix,
    label: props.label,
    invalid: props.invalid,
    ignoreArrowKeys: props.ignoreArrowKeys,
}));

const input = useTemplateRef('input');

defineExpose({
    focus: (options?: FocusOptions) => input.value?.focus(options),
    /** False while the text is not an amount or out of range. An empty optional field is valid and has a null model. */
    valid: computed(() => input.value?.valid ?? true),
});
</script>
