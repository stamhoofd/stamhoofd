<template>
    <span class="st-count-badge" :data-size="size ?? 'medium'" :data-variant="variant ?? 'primary'">{{ count }}</span>
</template>

<script setup lang="ts">
import type { IconVariant } from './IconVariant.ts';

defineProps<{
    /** The number to show, such as the number of unread items or the quantity of an item. */
    count: number;
    /** Background color. Defaults to primary. */
    variant?: IconVariant | 'gray';
    /** Medium (22 px, the default) beside text or in a button, small (16 px) in the corner of an STThumbnail. */
    size?: 'small' | 'medium';
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

// Same look as the legacy style-bubble of @stamhoofd/scss
.st-count-badge {
    --st-count-badge-background: #{$color-primary};

    display: inline-block;
    box-sizing: border-box;
    height: 22px;
    min-width: 22px;
    padding: 0 4px;
    border-radius: 30px;
    background: var(--st-count-badge-background);
    color: $color-background;
    font-size: 13px;
    font-weight: $font-weight-semibold;
    line-height: 22px;
    text-align: center;
    vertical-align: text-bottom;

    // Same as the style-bubble in the aside of the legacy style-image-with-icon
    &[data-size='small'] {
        height: 16px;
        min-width: 16px;
        max-width: 42px;
        overflow: hidden;
        font-size: 12px;
        font-weight: $font-weight-bold;
        line-height: 16px;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    &[data-variant='secondary'] {
        --st-count-badge-background: #{$color-secundary};
    }

    &[data-variant='tertiary'] {
        --st-count-badge-background: #{$color-tertiary};
    }

    &[data-variant='success'] {
        --st-count-badge-background: #{$color-success};
    }

    &[data-variant='warning'] {
        --st-count-badge-background: #{$color-warning};
    }

    &[data-variant='error'] {
        --st-count-badge-background: #{$color-error};
    }

    &[data-variant='gray'] {
        --st-count-badge-background: #{$color-gray-1};
    }
}
</style>
