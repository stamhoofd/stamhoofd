<template>
    <span class="st-tag">
        <STIcon class="tag-icon" :name="icon" :variant="variant" />
        <span class="text" :title="label">{{ label }}</span>
    </span>
</template>

<script setup lang="ts">
import STIcon from './STIcon.vue';

defineProps<{
    /** Full translated text, also available when visually truncated. */
    label: string;
    /** Decorative icon name from the Stamhoofd icon set. */
    icon: string;
    /** Semantic emphasis for a status. Omit for neutral metadata. */
    variant?: 'primary' | 'secondary' | 'tertiary' | 'success' | 'error' | 'warning';
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-tag {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    gap: 5px;
    height: 24px;
    max-width: min(100%, 280px);
    padding: 0 9px 0 7px;
    border: 1px solid $color-border;
    border-radius: 12px;
    color: $color-dark;
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    vertical-align: middle;

    @media (max-width: 550px) {
        max-width: min(100%, 200px);
    }

    > .text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    > .tag-icon {
        --st-icon-size: 14px;

        // Without a variant the icon is gray; STIcon colors it for a variant
        &:not([data-variant]) {
            color: $color-gray-1;
        }
    }
}
</style>
