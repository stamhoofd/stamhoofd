<template>
    <span class="st-list-item-detail">
        <STIcon v-if="icon" :name="icon" class="detail-icon" :data-variant="variant" />
        <span>{{ label }}</span>
    </span>
</template>

<script setup lang="ts">
import STIcon from './STIcon.vue';

defineProps<{
    /** Translated secondary text. Line breaks are preserved. */
    label: string;
    /** Decorative icon aligned with the first line. */
    icon?: string;
    /** Emphasise only the icon. Include the meaning in the label. */
    variant?: 'warning';
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-list-item-detail {
    display: flex;
    gap: 5px;
    color: $color-gray-text;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.5;
    white-space: pre-line;
    overflow-wrap: anywhere;
}

.detail-icon {
    --st-icon-size: 14px;
    margin-top: 3px;
    color: $color-gray-1;

    &[data-variant='warning'] {
        color: $color-warning;
    }
}
</style>
