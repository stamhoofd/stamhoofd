<template>
    <p :class="sizeClasses[size]">
        <slot />
    </p>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** Small (13 px) for text in lists and dialogs, medium (14 px, the default) for text in a view, large (16 px) for an introduction. */
    size?: 'small' | 'medium' | 'large';
}>(), {
    size: 'medium',
});

defineSlots<{
    default(): any;
}>();

// The classes of @stamhoofd/scss, so existing styles keep working
const sizeClasses = {
    small: 'style-description-small',
    medium: 'style-description',
    large: 'style-description-large',
} as const;
</script>
