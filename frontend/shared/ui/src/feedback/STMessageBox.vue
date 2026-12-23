<template>
    <p class="st-message-box" :class="variantClasses[variant]" :data-size="size" :role="variant === 'error' ? 'alert' : undefined">
        <span class="text"><slot /></span>
        <span v-if="$slots.button" class="button-slot"><slot name="button" /></span>
    </p>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** The meaning of the message. It sets the color and the icon. */
    variant?: 'info' | 'warning' | 'error' | 'success';
    /** Small is only for a message about one row in a list: it has the text size of a description, and no icon because the row already shows its status. */
    size?: 'small' | 'medium';
}>(), {
    variant: 'info',
    size: 'medium',
});

defineSlots<{
    /** The message. Say what is wrong and what the user can do, because the color alone does not explain it. */
    default(): any;
    /** One small outline STButton at the right, which moves below the text when there is little room. */
    button?(): any;
}>();

// The classes of @stamhoofd/scss, so existing styles keep working
const variantClasses = {
    info: 'info-box',
    warning: 'warning-box',
    error: 'error-box',
    success: 'success-box',
} as const;
</script>

<style scoped>
/* Without the margin of the legacy classes: the parent spaces it, such as STSection */
.st-message-box {
    flex-flow: row wrap;
    gap: 8px 15px;
    margin: 0;

    &[data-size='small'] {
        min-height: 0;
        padding: 12px 10px 12px 15px;
        font-size: 13px;
        line-height: 20px;

        &::before {
            display: none;
        }
    }
}

.text {
    /* Without room for this width next to the button, the button moves below the text */
    flex: 1 1 220px;
    min-width: 0;
}

.button-slot {
    flex: none;
}
</style>
