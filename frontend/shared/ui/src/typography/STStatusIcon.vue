<template>
    <STIcon class="st-status-icon" :name="icon" :size="size" :label="label" :data-status="variant" />
</template>

<script setup lang="ts">
import type { StatusVariant } from './StatusVariant.ts';
import STIcon from './STIcon.vue';

withDefaults(defineProps<{
    /** Icon name from the Stamhoofd icon set. Use a filled icon, such as success, help, canceled or declined. */
    icon: string;
    /** Color of the status. */
    variant?: StatusVariant;
    /** Translated name of the status. Leave it out when the status is also in the text next to the icon. */
    label?: string;
    /** Small (16 px), medium (20 px) or large (24 px). */
    size?: 'small' | 'medium' | 'large';
}>(), {
    variant: 'gray',
    label: undefined,
    size: 'large',
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use './status-colors.scss' as *;

.st-status-icon {
    color: $color-gray-1;

    &[data-status='success'] {
        color: $color-success;
    }

    &[data-status='warning'] {
        color: $color-status-warning;
        @include dark-sign;
    }

    &[data-status='error'] {
        color: $color-error;
    }
}
</style>
