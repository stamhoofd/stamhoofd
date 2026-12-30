<template>
    <STCard size="small" smartphone-layout="edge">
        <div class="statistics-panel">
            <STMetricTabs v-model="model" :label="$t('Cijfers')" :loading="loading">
                <STMetricTab
                    v-for="{ id, testId, comparison, progress, ...metric } of metrics"
                    :key="id"
                    v-tooltip="loading ? undefined : metric.exactValue ?? progress?.text"
                    :value="id"
                    :label="metric.name"
                    :amount="metric.value"
                    :trend="comparison?.trend"
                    :trend-label="comparison && trendLabels[comparison.trend]"
                    :change="getChangeText(comparison)"
                    :progress="progress?.share"
                    :progress-label="progress?.text"
                    :description="metric.detail"
                    :note="metric.secondDetail"
                    :data-testid="testId"
                />
            </STMetricTabs>
            <div class="content" :aria-busy="loading || undefined">
                <svg v-if="loading" class="chart-skeleton" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    <path class="area" d="M0 100V78C8 78 10 52 18 52S28 70 36 66S46 30 56 34S66 58 74 52S88 18 100 22V100Z" />
                    <path v-for="y of [0.5, 25, 50, 75, 99.5]" :key="y" class="line" :d="`M0 ${y}H100`" />
                </svg>
                <div v-if="loading && $slots.loading" class="loading">
                    <slot name="loading" />
                </div>
                <slot v-if="!loading" />
            </div>
        </div>
    </STCard>
</template>

<script lang="ts" setup>
import STCard from '@stamhoofd/ui/layout/STCard.vue';
import STMetricTab from '@stamhoofd/ui/navigation/STMetricTab.vue';
import STMetricTabs from '@stamhoofd/ui/navigation/STMetricTabs.vue';
import type { StatisticsMetricTab } from './StatisticsMetricTab';
import type { StatisticsMetric } from './webshopStatistics';

/** The totals as tabs above the chart, in one card. */
defineProps<{
    metrics: StatisticsMetricTab[];
    /** Shows the names with a placeholder for the numbers and the chart, in the same place. */
    loading?: boolean;
}>();

defineSlots<{
    /** The chart. */
    default: () => unknown;
    /** Explains above the placeholder why loading takes long. */
    loading?: () => unknown;
}>();

const model = defineModel<StatisticsMetric>({ required: true });

const trendLabels = { up: $t('Gestegen'), down: $t('Gedaald'), same: $t('Gelijk gebleven') };

/** The arrow already shows whether it is more or less. */
function getChangeText(comparison: StatisticsMetricTab['comparison']) {
    return comparison && comparison.trend !== 'same' && comparison.percentage !== null ? `${Math.abs(comparison.percentage)}%` : undefined;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.statistics-panel {
    // The card runs from edge to edge there. With the padding of the tabs, their text lines up with the title of the page.
    @media (max-width: 600px) {
        margin-inline: -10px;
    }
}

// The same height with or without orders, so the page does not move when choosing another period
.content {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    height: 280px;
    margin-top: 18px;

    @media (max-width: 600px) {
        height: 220px;
    }
}

.loading {
    display: flex;
    justify-content: center;
}

// In the same place: the message replaces the chart, so nothing is behind the text
.chart-skeleton,
.loading {
    grid-area: 1 / 1;
}

.chart-skeleton:has(+ .loading) {
    opacity: 0;
}

.chart-skeleton {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    // The room of the dates
    padding: 5px 0 30px;
    transition: opacity 0.3s;

    > .area {
        fill: $color-background-shade;
        animation: chart-skeleton 1.6s ease-in-out infinite alternate;

        @media (prefers-reduced-motion: reduce) {
            animation: none;
        }
    }

    > .line {
        fill: none;
        stroke: $color-border-lighter;
        stroke-width: 1px;
        vector-effect: non-scaling-stroke;
    }
}

@keyframes chart-skeleton {
    from {
        opacity: 0.45;
    }
}
</style>
