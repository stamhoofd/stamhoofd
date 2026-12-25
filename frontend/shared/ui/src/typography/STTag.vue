<template>
    <span class="st-tag">
        <STIcon class="tag-icon" :name="icon" :variant="variant" :label="iconLabel" />
        <span class="text" :title="iconLabel ? undefined : label">{{ label }}</span>
    </span>
</template>

<script setup lang="ts">
import type { IconVariant } from './IconVariant.ts';
import STIcon from './STIcon.vue';

defineProps<{
    /** Full translated text, also available when visually truncated. */
    label: string;
    /** Decorative icon name from the Stamhoofd icon set. */
    icon: string;
    /** Accessible name of an icon that adds something to the label, such as delivery to a date. Then give the tag a tooltip with both, which replaces the title of a truncated label. */
    iconLabel?: string;
    /** Semantic emphasis for a status. Omit for neutral metadata. */
    variant?: IconVariant;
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
    max-width: 100%;
    padding: 0 9px 0 7px;
    border: 1px solid $color-border;
    border-radius: 12px;
    // Never use a gray here: the small text in a thin border is too hard to read. Also applies to a neutral icon.
    color: $color-dark-lighter;
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    vertical-align: middle;

    // Limits the tag to 280 px, or 200 px on a phone. Not on the tag itself: combined with 100%, a parent that is as wide as
    // its content ignores the limit and reserves room for the full text.
    > .text {
        max-width: 243px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;

        @media (max-width: 550px) {
            max-width: 163px;
        }
    }

    > .tag-icon {
        --st-icon-size: 14px;
    }
}
</style>
