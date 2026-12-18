<template>
    <div class="st-table-row-footer">
        <slot />
    </div>
</template>

<script setup lang="ts">
defineSlots<{
    /** Metadata tags in display order. */
    default(): unknown;
}>();
</script>

<style scoped lang="scss">
.st-table-row-footer {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
}
</style>
