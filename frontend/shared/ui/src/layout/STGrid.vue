<template>
    <div class="st-grid">
        <slot />
    </div>
</template>

<script setup lang="ts">
defineSlots<{
    /** The STGridItem rows. Their columns line up over the whole grid. */
    default?(): any;
}>();
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-grid {
    padding: 0;
    margin: 0 calc(-1 * var(--st-horizontal-padding, 40px));
    position: relative;
    display: grid;
    gap: calc(2 * var(--st-list-padding, 15px)) 0;
    grid-template-columns: [start] var(--st-horizontal-padding, 40px) auto [line-start] 1fr auto auto var(--st-horizontal-padding, 40px) [end line-end];
    grid-template-columns: [start] var(--st-horizontal-padding, 40px) auto [line-start] 1fr fit-content(40%) fit-content(40%) var(--st-horizontal-padding, 40px) [end line-end];

    padding-top: var(--st-list-padding-top, var(--st-list-padding, 15px));
    padding-bottom: var(--st-list-padding-bottom, var(--st-list-padding, 15px));

    +.style-button-bar {
        margin-top: 15px;
    }

    // Legacy modifier class: the right column takes as much room as the middle column
    &.split {
        grid-template-columns: [start] var(--st-horizontal-padding, 40px) auto [line-start] 1fr auto 1fr var(--st-horizontal-padding, 40px) [end line-end];
    }

}
</style>
