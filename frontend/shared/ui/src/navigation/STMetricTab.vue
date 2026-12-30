<template>
    <button
        ref="button"
        type="button"
        role="tab"
        class="st-metric-tab"
        :aria-selected="value === selected"
        :tabindex="value === tabStop ? 0 : -1"
        :style="{ '--amount-size': amountSize }"
        @click="select(value)"
        @keydown="onKeydown"
    >
        <span class="label">{{ label }}</span>
        <span v-if="loading" class="total">
            <span class="amount"><STSkeleton class="amount-skeleton" /></span>
        </span>
        <span v-else class="total">
            <span class="amount" data-testid="metric-amount">{{ amount }}</span>
            <span v-if="trend" class="change">
                <STIcon v-bind="trendIcons[trend]" size="small" :label="trendLabel" />
                <template v-if="change">{{ change }}</template>
            </span>
            <STProgressPercentage v-else-if="progress !== undefined" :progress="progress" :label="progressLabel ?? formatProgress(progress)" />
        </span>
        <span class="details">
            <STSkeleton v-if="loading" class="description-skeleton" />
            <template v-else>
                <span v-if="description" class="description" data-testid="metric-description">{{ description }}</span>
                <span v-if="note" class="description">{{ note }}</span>
            </template>
        </span>
    </button>
</template>

<script lang="ts" setup generic="T">
import { computed, onBeforeUnmount, useTemplateRef } from 'vue';
import { formatProgress } from '../feedback/formatProgress.ts';
import STProgressPercentage from '../feedback/STProgressPercentage.vue';
import STSkeleton from '../feedback/STSkeleton.vue';
import STIcon from '../typography/STIcon.vue';
import { getTextWidth, useMetricTabs } from './useMetricTabs.ts';

const props = withDefaults(defineProps<{
    /** What the `v-model` of STMetricTabs gets when this tab is selected. */
    value: T;
    /** What the amount is, such as “Omzet”. */
    label: string;
    /** The formatted amount. It gets smaller where there is no room for it. */
    amount: string;
    /** An arrow after the amount: how it changed since an earlier amount. */
    trend?: 'up' | 'down' | 'same';
    /** What the arrow means, for screen readers, such as “Gestegen”. Give it with every `trend`: without it, the direction is only visible. */
    trendLabel?: string;
    /** Text after the arrow, such as “12%”. */
    change?: string;
    /** From 0 to 1: a small ring with a percentage after the amount. Not together with `trend`. */
    progress?: number;
    /** What the ring shows, for screen readers. */
    progressLabel?: string;
    /** Below the amount, such as the earlier amount. */
    description?: string;
    /** A second line below the amount. */
    note?: string;
}>(), {
    trend: undefined,
    trendLabel: undefined,
    change: undefined,
    progress: undefined,
    progressLabel: undefined,
    description: undefined,
    note: undefined,
});

const trendIcons = {
    up: { name: 'arrow-up', variant: 'success' },
    down: { name: 'arrow-down', variant: 'error' },
    same: { name: 'min', variant: 'primary' },
} as const;

const button = useTemplateRef<HTMLElement>('button');
const { selected, tabStop, loading, amountSize, select, onKeydown, register } = useMetricTabs();

const suffixWidth = computed(() => {
    // The texts are 12 px
    if (props.trend) {
        return props.change ? 26 + getTextWidth(props.change) * 12 : 24;
    }
    return props.progress === undefined ? 0 : 24 + getTextWidth(formatProgress(props.progress)) * 12;
});

onBeforeUnmount(register(computed(() => ({ value: props.value, amount: props.amount, suffixWidth: suffixWidth.value, element: button.value }))));
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-metric-tab {
    // The size of the amount follows the width of its own tab
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding: 12px 15px;
    border-radius: $border-radius;
    text-align: left;
    color: $color-gray-text;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 0.15s;

    @media (max-width: 600px) {
        padding-inline: 10px;
    }

    > * {
        transition: color 0.2s, opacity 0.2s;
    }

    &[aria-selected='true'] > .label {
        color: $color-dark;
    }

    @media (hover: hover) {
        &:not([aria-selected='true']):hover {
            background: $color-background-shade;
        }
    }

    &:active > * {
        opacity: 0.4;
    }

    &:focus-visible {
        @include focus-outline;
        outline-offset: -2px;
    }
}

.label {
    font-size: 13px;
    font-weight: $font-weight-semibold;
    line-height: 1.4;
}

.total {
    display: flex;
    align-items: center;
    gap: 7px;
    // Also for a smaller amount
    min-height: 34px;
    white-space: nowrap;
}

.change {
    display: flex;
    align-items: center;
    gap: 2px;
    font-size: 12px;
    font-weight: $font-weight-semibold;
    line-height: 1.5;
    color: $color-dark;
}

.amount {
    // Smaller in a narrow tab, and as small as needed for a long amount with a change next to it
    --maximum-size: 24px;

    font-size: clamp(11px, var(--amount-size), var(--maximum-size));
    font-weight: $font-weight-semibold;
    line-height: 1.4;
    white-space: nowrap;
    color: $color-dark;

    @container (max-width: 175px) {
        --maximum-size: 20px;
    }

    @container (max-width: 130px) {
        --maximum-size: 18px;
    }
}

.details {
    max-width: 100%;
    // Also without a text
    min-height: 18px;
    font-size: 12px;
    font-weight: $font-weight-medium;
    line-height: 1.5;
    color: $color-gray-text;
}

.description {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.amount-skeleton {
    --st-skeleton-width: 70px;
    --st-skeleton-height: 20px;

    vertical-align: middle;
}

.description-skeleton {
    --st-skeleton-width: 90px;
    --st-skeleton-height: 10px;
}
</style>
