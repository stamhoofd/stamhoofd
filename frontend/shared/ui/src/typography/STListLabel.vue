<template>
    <span class="st-list-label">
        <span class="icon" :class="icon" :data-color="iconColor" aria-hidden="true" />
        <span class="text" :title="label">{{ label }}</span>
    </span>
</template>

<script setup lang="ts">
defineProps<{
    /** Full translated text, also available when visually truncated. */
    label: string;
    /** Decorative icon name from the Stamhoofd icon set. */
    icon: string;
    /** Only the icon is tinted. Omit for a neutral label. */
    iconColor?: 'primary' | 'secondary' | 'tertiary' | 'success' | 'error' | 'warning';
}>();
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-list-label {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    gap: 5px;
    height: 24px;
    max-width: min(100%, 280px);
    padding: 0 9px 0 7px;
    border: 1px solid $color-border;
    border-radius: 12px;
    color: color-mix(in srgb, $color-dark 55%, $color-gray-text);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
    vertical-align: middle;

    @media (max-width: 550px) {
        max-width: min(100%, 200px);
    }

    > .text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    > .icon {
        flex: none;
        width: 14px;
        height: 14px;
        color: $color-gray-1;

        &::before {
            font-size: 14px;
        }

        &[data-color='primary'] { color: $color-primary; }
        &[data-color='secondary'] { color: $color-secundary; }
        &[data-color='tertiary'] { color: $color-tertiary; }
        &[data-color='success'] { color: $color-success; }
        &[data-color='error'] { color: $color-error; }
        &[data-color='warning'] { color: $color-warning; }
    }
}
</style>
