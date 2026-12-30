<template>
    <div class="st-floating-panel" :data-direction="direction" :data-click-through="clickThrough ? '' : undefined">
        <div v-if="$slots.default" class="text">
            <slot />
        </div>
        <div v-if="$slots.actions" class="actions">
            <slot name="actions" />
        </div>
    </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    /** Row for a short text with buttons next to it, column for icon buttons below each other. */
    direction?: 'row' | 'column';
    /** Clicks and drags on the text and around the actions reach what is below the panel, e.g. a plan you draw on. */
    clickThrough?: boolean;
}>(), {
    direction: 'row',
    clickThrough: false,
});

defineSlots<{
    /** A short text. Wraps when it does not fit. */
    default?(): unknown;
    /** STButtons. They keep their width. */
    actions?(): unknown;
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-floating-panel {
    --color-current-background: #{$color-background};
    --color-current-background-shade: #{$color-background-shade};
    --color-current-background-shade-darker: #{$color-background-shade-darker};
    @include raised-surface;
    @include menu-border;

    display: flex;
    align-items: center;
    gap: 14px;
    box-sizing: border-box;
    width: max-content;
    max-width: 100%;
    padding: 8px 14px;
    border-radius: 10px;
    background: $color-background;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1), 0 2px 8px rgba(0, 0, 0, 0.14);
    color: $color-dark;
    font-size: 14px;
    font-weight: $font-weight-medium;
    line-height: 20px;

    > .text {
        min-width: 0;
    }

    > .actions {
        display: flex;
        flex: none;
        align-items: center;
        gap: inherit;
    }

    &[data-direction='column'] {
        padding: 8px;

        // Icon buttons react to a click up to halfway the next one
        > .actions {
            flex-direction: column;
            gap: 16px;
        }
    }

    &[data-click-through] {
        pointer-events: none;

        > .actions {
            pointer-events: auto;
        }
    }
}
</style>
