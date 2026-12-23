<template>
    <FloatInput v-bind="props" v-model="model" suffix="%" percentage />
</template>

<script lang="ts" setup generic="T extends number | null">
import type { Ref } from 'vue';
import FloatInput from './FloatInput.vue';

const props = withDefaults(defineProps<{
    min?: number | null;
    max?: number | null;
    placeholder?: string;
    disabled?: boolean;
    required?: boolean;
}>(), {
    min: 0,
    max: 10000,
    placeholder: '',
    disabled: false,
    required: true,
});

// Generic: only becomes null when the field is not required
const model = defineModel<T>('modelValue', {
    required: true,
}) as Ref<number | null>;
</script>
