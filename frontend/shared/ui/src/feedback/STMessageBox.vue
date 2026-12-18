<template>
    <p :class="variantClasses[variant]" :role="variant === 'error' ? 'alert' : undefined">
        <slot />
    </p>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** The meaning of the message. It sets the color and the icon. */
    variant?: 'info' | 'warning' | 'error' | 'success';
}>(), {
    variant: 'info',
});

defineSlots<{
    /** The message. Say what is wrong and what the user can do, because the color alone does not explain it. */
    default(): any;
}>();

// The classes of @stamhoofd/scss, so existing styles keep working
const variantClasses = {
    info: 'info-box',
    warning: 'warning-box',
    error: 'error-box',
    success: 'success-box',
} as const;
</script>
