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
