<template>
    <span class="st-filter-pill-bar-section">
        <slot />
    </span>
</template>

<script setup lang="ts">
defineSlots<{
    /** A gray text (STSecondaryText) followed by its read-only pills, or tags (STTag). */
    default?(): any;
}>();
</script>

<style lang="scss" scoped>
// One phrase of a read-only STFilterPillBar, such as “Gevraagd als” with its pills. It wraps on its own, and the bar
// keeps more space between two sections than between the pills of one section.
.st-filter-pill-bar-section {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--st-filter-pill-bar-line-gap, 8px) var(--st-filter-pill-bar-gap, 6px);
    min-width: 0;
    max-width: 100%;
}
</style>
