<template>
    <span class="list-label">
        <span class="icon text-size" :class="[icon, color]" />
        <span>{{ value }}</span>
    </span>
</template>

<script setup lang="ts">
defineProps<{ icon: string, value: string, color?: string }>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.list-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 280px;
    padding: 2px 6px;
    border: 1px solid $color-gray-3;
    border-radius: 6px;
    font-size: 12px;
    line-height: 16px;
    color: $color-gray-4;

    @media (max-width: 600px) {
        max-width: 200px;
    }

    .icon {
        font-size: 14px;
    }

    > :last-child {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
}
</style>
