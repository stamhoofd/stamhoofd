<template>
    <div v-if="columns.length" class="st-table-row-auto-columns">
        <div v-for="(value, index) in columns" :key="index" :title="value">
            {{ value }}
        </div>
    </div>
</template>

<script setup lang="ts">
defineProps<{
    /** Visible, formatted values in display order. The first is the title. */
    columns: readonly string[];
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-table-row-auto-columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    text-align: left;
    color: $color-gray-text;
    font-size: 14px;
    line-height: 1;

    > div {
        min-height: 1em;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;

        &:first-child {
            color: $color-dark;
            font-weight: $font-weight-medium;
            font-size: 16px;
        }
    }
}
</style>
