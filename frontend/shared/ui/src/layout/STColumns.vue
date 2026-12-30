<template>
    <div class="st-columns">
        <slot />
    </div>
</template>

<script setup lang="ts">
defineSlots<{
    /**
     * One element per column, such as a title with an STDefinitionList. Each column is at least 250 px wide,
     * so columns that do not fit move below each other.
     */
    default(): any;
}>();
</script>

<style lang="scss" scoped>
.st-columns {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(250px, 100%), 1fr));
    gap: 25px 35px;

    // A list widens itself by the padding of the view, which would run its lines into the next column. The 15px that
    // remain are part of its rows, so the gap makes room for them.
    --st-horizontal-padding: 0px;
}
</style>
