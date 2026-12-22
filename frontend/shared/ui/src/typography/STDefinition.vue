<template>
    <h3 class="style-definition-label">
        {{ label }}
    </h3>
    <p
        v-bind="$attrs"
        class="style-definition-text"
        :class="{ 'with-icons': !!$slots.suffix, 'pre-wrap': !$slots.default, placeholder: !$slots.default && !value }"
    >
        <template v-if="$slots.suffix">
            <span><slot>{{ value || placeholder }}</slot></span>
            <slot name="suffix" />
        </template>
        <slot v-else>
            {{ value || placeholder }}
        </slot>
    </p>
</template>

<script setup lang="ts">
defineOptions({
    inheritAttrs: false,
});

withDefaults(defineProps<{
    /** Already translated name of the value, shown small and in capitals above it. */
    label: string;
    /** The value as text. Its line breaks are preserved. Use the default slot for other content, such as an STCopyable. */
    value?: string | null;
    /** Already translated gray text when there is no value, such as `Geen`. */
    placeholder?: string;
}>(), {
    value: undefined,
    placeholder: undefined,
});

defineSlots<{
    /** The value, instead of the `value` prop. */
    default?(): any;
    /** Icons behind the value, such as an STIcon with a status. A long value then ends in an ellipsis on one line: put a `v-if` on the template of the slot, not on the icon. */
    suffix?(): any;
}>();
</script>
