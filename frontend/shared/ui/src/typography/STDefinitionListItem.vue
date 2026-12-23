<template>
    <dt>{{ label }}</dt>
    <dd v-bind="$attrs" :class="{ 'pre-wrap': !$slots.default }">
        <slot>{{ value }}</slot>
    </dd>
</template>

<script setup lang="ts">
defineOptions({
    inheritAttrs: false,
});

withDefaults(defineProps<{
    /** Already translated name of the value, shown in the first column. */
    label: string;
    /** The value as text. Its line breaks are preserved. Use the default slot for other content, such as an STCopyable. */
    value?: string | null;
}>(), {
    value: undefined,
});

defineSlots<{
    /** The value, instead of the `value` prop. */
    default?(): any;
}>();
</script>

<style lang="scss" scoped>
dd {
    margin: 0;
}

// An input, such as a small STDropdown, is higher than the text of the label
dt:has(+ dd .input),
dd:has(.input) {
    align-self: center;
}

// The input keeps its own width
dd:has(.input) {
    display: flex;
}
</style>
