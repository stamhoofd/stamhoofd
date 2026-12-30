<template>
    <div class="st-floating-panel" :data-click-through="clickThrough ? '' : undefined">
        <div v-if="$slots.default" class="text">
            <slot />
        </div>
        <div v-if="$slots.actions" class="actions">
            <slot name="actions" />
        </div>
    </div>
</template>

<script setup lang="ts">
defineProps<{
    /** Clicks and drags next to the actions reach what is below the panel, e.g. a plan you draw on. */
    clickThrough?: boolean;
}>();

defineSlots<{
    /** A short text. Wraps when it does not fit. */
    default?(): unknown;
    /** STButtons. They keep their width. */
    actions?(): unknown;
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;
@use './floating-surface.scss' as *;

.st-floating-panel {
    @include floating-surface;
    display: flex;
    align-items: center;
    gap: 14px;
    width: max-content;
    max-width: 100%;
    padding: 8px 14px;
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

    &[data-click-through] {
        pointer-events: none;

        > .actions > :slotted(*) {
            pointer-events: auto;
        }
    }
}
</style>
