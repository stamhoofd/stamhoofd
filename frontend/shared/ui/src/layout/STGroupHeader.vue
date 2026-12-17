<template>
    <component
        :is="expanded === undefined ? 'div' : 'button'"
        class="st-group-header"
        :type="expanded === undefined ? undefined : 'button'"
        :aria-expanded="expanded"
        :data-variant="variant"
        @click="toggle"
    >
        <span class="indicator">
            <STIcon v-if="expanded !== undefined" size="small" :name="expanded ? 'arrow-down-small' : 'arrow-right-small'" />
        </span>
        <STIcon v-if="icon" class="symbol" :name="icon" />
        <span class="label" :title="label">{{ label }}</span>
        <span v-if="count === null" class="loading" aria-busy="true" />
        <span v-else-if="count !== undefined" class="count">{{ count }}</span>
    </component>
</template>

<script setup lang="ts">
import STIcon from '../typography/STIcon.vue';

defineProps<{
    /** Translated group name. */
    label: string;
    /** Decorative icon from the Stamhoofd set. */
    icon?: string;
    /** Omit for a neutral background. */
    variant?: 'primary' | 'secondary' | 'tertiary' | 'success' | 'error';
    /** Pass a formatted value, null while loading, or omit to hide. */
    count?: string | number | null;
}>();

/** Omit for a static header. The parent controls row visibility. */
const expanded = defineModel<boolean>('expanded', { default: undefined });

function toggle() {
    if (expanded.value !== undefined) {
        expanded.value = !expanded.value;
    }
}
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.st-group-header {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    height: 34px;
    margin: 0;
    padding: 0 10px;
    border: 0;
    border-radius: $border-radius;
    background: $color-background-shade-darker;
    color: $color-dark;
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.4;

    &[aria-expanded] {
        cursor: pointer;

        &:focus-visible {
            outline: 2px solid $color-primary;
        }
    }

    .indicator {
        display: flex;
        flex: 0 0 32px;
        color: $color-gray-1;

        @media (max-width: 550px) {
            flex-basis: 20px;
        }
    }

    .symbol {
        --st-icon-size: 14px;
        margin-right: 6px;
        color: $color-gray-1;
    }

    @each $name, $accent, $background, $amount in (
        (primary, $color-primary, $color-primary-background, 62%),
        (secondary, $color-secundary, $color-secundary-background, 34%),
        (tertiary, $color-tertiary, $color-tertiary-background, 34%),
        (success, $color-success, $color-success-background, 42%),
        (error, $color-error, $color-error-background, 34%)
    ) {
        &[data-variant='#{$name}'] {
            background: color-mix(in srgb, #{$background} #{$amount}, #{$color-background-shade});

            .symbol {
                color: $accent;
            }
        }
    }

    .label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .count, .loading {
        flex: none;
        margin-left: 7px;
        color: $color-gray-text;
        font-size: 13px;
        font-weight: 500;
    }

    .loading {
        width: 28px;
        height: 12px;
        border-radius: 4px;
        background: $color-border;
    }
}
</style>
