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
    gap: 25px 20px;
}
</style>
