<template>
    <div class="automatic">
        <div v-for="column of columns" :key="column.id">
            {{ column.getFormattedValue(order) }}
        </div>
    </div>
</template>

<script lang="ts" setup>
import type { Column } from '#tables/classes/Column.ts';
import type { PreviewOrder } from './orders';

defineProps<{ columns: Column<PreviewOrder, string>[]; order: PreviewOrder }>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.automatic {
    display: grid;
    gap: 6px;
    color: $color-gray-text;
    font-size: 14px;
    line-height: 14px;
    padding: 5px 0;

    > div {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    > :first-child {
        color: $color-dark;
        font-size: 16px;
        line-height: 16px;
        font-weight: $font-weight-medium;
    }
}
</style>
