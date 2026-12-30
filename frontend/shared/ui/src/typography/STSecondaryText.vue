<template>
    <span class="st-secondary-text" :data-variant="variant" :data-contrast="contrast ? '' : undefined">
        <STSpinner v-if="loading" size="small" class="detail-spinner" />
        <STIcon v-else-if="icon" :name="icon" class="detail-icon" :data-variant="variant" />
        <span>{{ label }}</span>
    </span>
</template>

<script setup lang="ts">
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from './STIcon.vue';

defineProps<{
    /** Translated secondary text. Line breaks are preserved. */
    label: string;
    /** Decorative icon aligned with the first line. */
    icon?: string;
    /** Color of the icon. The label of success is dark instead of gray. Include the meaning in the label. */
    variant?: 'warning' | 'success';
    /** Show a small spinner instead of the icon. Say what is loading in the label. */
    loading?: boolean;
    /** A darker gray, for text above something else, such as above the placeholder of what is loading. */
    contrast?: boolean;
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-secondary-text {
    display: flex;
    gap: 5px;
    color: $color-gray-text;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.5;
    white-space: pre-line;
    overflow-wrap: anywhere;

    &[data-variant='success'] {
        color: $color-dark;
    }

    &[data-contrast] {
        color: $color-dark-lighter;
    }
}

.detail-spinner {
    --st-spinner-color: #{$color-gray-1};
    flex-shrink: 0;
    margin-top: 3px;
}

.detail-icon {
    --st-icon-size: 14px;
    margin-top: 3px;
    color: $color-gray-1;

    &[data-variant='warning'] {
        @include color-on-background($color-warning);
    }

    &[data-variant='success'] {
        @include color-on-background($color-success);
    }
}
</style>
