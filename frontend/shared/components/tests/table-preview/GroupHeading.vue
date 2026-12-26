<template>
    <button type="button" class="button group-heading" :data-color="statusStyle?.color" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
        <span class="icon tiny" :class="collapsed ? 'arrow-right-small' : 'arrow-down-small'" />
        <span v-if="statusStyle" class="icon text-size" :class="[statusStyle.icon, statusStyle.iconColor]" />
        <span class="group-name">{{ name }}</span>
        <span v-if="count === null" class="placeholder-skeleton" />
        <span v-else class="count">{{ Formatter.integer(count) }}</span>
    </button>
</template>

<script lang="ts" setup>
import { Formatter } from '@stamhoofd/utility';

defineProps<{ name: string; count: number | null; statusStyle?: { icon: string; color: string; iconColor: string } }>();
const collapsed = defineModel<boolean>({ default: false });
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.group-heading {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: flex-start;
    height: 34px;
    margin-top: 10px;

    &:first-child {
        margin-top: 0;
    }
    padding: 0 10px;
    border-radius: 8px;
    background: $color-background-shade-darker;
    color: $color-dark;
    font-size: 14px;
    font-weight: 600;

    @each $name, $color in (info: $color-primary-background, secundary: $color-secundary-background, tertiary: $color-tertiary-background, success: $color-success-background, error: $color-error-background) {
        &[data-color="#{$name}"] {
            background: color-mix(in srgb, #{$color} var(--tint, 34%), #{$color-background-shade});
        }
    }

    &[data-color="info"] {
        --tint: 62%;
    }

    &[data-color="success"] {
        --tint: 42%;
    }

    .icon:first-child {
        margin-right: 16px;

        @media (max-width: 599px) {
            margin-right: 4px;
        }
    }

    .icon.text-size {
        margin-right: 6px;
    }

    .group-name {
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .count, .placeholder-skeleton {
        flex-shrink: 0;
        margin-left: 8px;
        color: $color-gray-4;
        font-weight: 500;
    }

    .placeholder-skeleton {
        width: 28px;
        height: 12px;
    }
}
</style>
