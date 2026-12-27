<template>
    <component
        :is="expanded === null ? 'h2' : 'button'"
        class="st-table-group-header"
        :type="expanded === null ? undefined : 'button'"
        :aria-expanded="expanded ?? undefined"
        :data-variant="variant"
        @click="toggle"
    >
        <span class="indicator">
            <STIcon v-if="expanded !== null" size="small" :name="expanded ? 'arrow-down-small' : 'arrow-right-small'" />
        </span>
        <STIcon v-if="icon" class="symbol" :name="icon" />
        <span class="caption">
            <span class="label" :title="label">{{ label }}</span>
            <span v-if="count !== null && count !== undefined" class="count">{{ count }}</span>
        </span>
        <span v-if="count === null" class="loading" aria-busy="true" />
    </component>
</template>

<script setup lang="ts">
import STIcon from '#typography/STIcon.vue';

defineProps<{
    /** Translated group name. */
    label: string;
    /** Decorative icon from the Stamhoofd set. */
    icon?: string;
    /** Omit for a neutral background. */
    variant?: 'primary' | 'secondary' | 'tertiary' | 'success' | 'warning' | 'error';
    /** Pass a formatted value, null while loading, or omit to hide. */
    count?: string | number | null;
}>();

/** Omit for a static header. The parent controls row visibility. */
const expanded = defineModel<boolean | null>('expanded', { default: null });

function toggle() {
    if (expanded.value !== null) {
        expanded.value = !expanded.value;
    }
}
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '../typography/status-colors.scss' as *;

.st-table-group-header {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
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
            @include focus-outline;
        }
    }

    .indicator {
        display: flex;
        flex: 0 0 32px;
        color: $color-gray-1;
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
        (warning, $color-status-warning, $color-status-warning, 14%),
        (error, $color-error, $color-error-background, 34%)
    ) {
        &[data-variant='#{$name}'] {
            background: color-mix(in srgb, #{$background} #{$amount}, #{$color-background-shade});

            .symbol {
                color: $accent;
            }
        }
    }

    &[data-variant='warning'] .symbol {
        @include dark-sign;
    }

    .caption {
        display: flex;
        align-items: baseline;
        min-width: 0;
    }

    .label, .count {
        text-box: trim-both cap alphabetic;
        // Leave room for accents and descenders when the label is truncated.
        padding-block: 5px;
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
        background: $color-overlay-shadow;
    }
}
</style>
