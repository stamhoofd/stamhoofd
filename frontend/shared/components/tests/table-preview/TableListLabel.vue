<template>
    <span class="list-label">
        <span class="icon text-size" :class="[icon, color]" />
        <span>{{ value }}</span>
    </span>
</template>

<script setup lang="ts">
defineProps<{ icon: string; value: string; color?: string }>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.list-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 280px;
    height: 24px;
    box-sizing: border-box;
    padding: 0 9px 0 7px;
    background: $color-background;
    border: 1px solid $color-border;
    border-radius: 12px;
    font-size: 12px;
    line-height: 16px;
    color: color-mix(in srgb, $color-dark 55%, $color-gray-text);

    @media (max-width: 600px) {
        max-width: 200px;
    }

    .icon:not(.blue, .green, .red, .secundary, .tertiary) {
        color: $color-gray-1;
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
