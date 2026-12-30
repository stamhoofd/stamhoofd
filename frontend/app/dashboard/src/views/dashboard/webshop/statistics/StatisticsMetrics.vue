<template>
    <STCard size="small" smartphone-layout="edge">
        <div class="statistics-panel">
            <div class="tabs">
                <div ref="list" class="statistics-metrics" role="tablist" :aria-label="$t('Cijfers')" :style="{ '--value-size': valueSize }">
                    <button
                        v-for="(metric, index) of metrics"
                        :key="metric.id"
                        ref="tabs"
                        v-tooltip="metric.exactValue"
                        type="button"
                        role="tab"
                        class="metric"
                        :aria-selected="metric.id === model"
                        :tabindex="index === tabIndex ? 0 : -1"
                        @click="model = metric.id"
                        @keydown="onKeydown($event, index)"
                    >
                        <span class="name">{{ metric.name }}</span>
                        <span v-if="loading" class="total">
                            <span class="value"><STSkeleton class="value-skeleton" /></span>
                        </span>
                        <span v-else class="total">
                            <span class="value" :data-testid="metric.testId">{{ metric.value }}</span>
                            <span v-if="metric.comparison" class="change" :data-trend="metric.comparison.trend">
                                <STIcon :name="trendIcons[metric.comparison.trend]" size="small" :label="metric.comparison.trend === 'same' ? $t('Gelijk gebleven') : undefined" />
                                <template v-if="metric.comparison.trend !== 'same' && metric.comparison.percentage !== null">{{ Math.abs(metric.comparison.percentage) }}%</template>
                            </span>
                            <StatisticsRing v-else-if="metric.progress" v-tooltip="metric.progress.text" :progress="metric.progress.share" :label="metric.progress.text" />
                        </span>
                        <span class="detail">
                            <STSkeleton v-if="loading" class="detail-skeleton" />
                            <template v-else>
                                <span v-if="metric.detail" class="description" :data-testid="metric.detailTestId">{{ metric.detail }}</span>
                                <span v-if="metric.secondDetail" class="description">{{ metric.secondDetail }}</span>
                            </template>
                        </span>
                    </button>
                </div>
                <div v-if="indicator && !loading" class="indicator" :class="{ animated }" :style="indicator" />
            </div>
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
import STSkeleton from '@stamhoofd/ui/feedback/STSkeleton.vue';
import STCard from '@stamhoofd/ui/layout/STCard.vue';
import { useTabKeyboard } from '@stamhoofd/ui/navigation/useTabKeyboard.ts';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { useResizeObserver } from '@stamhoofd/ui/hooks/useResizeObserver.ts';
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import StatisticsRing from './StatisticsRing.vue';
import type { StatisticsMetricTab } from './StatisticsMetricTab';
import type { StatisticsMetric } from './webshopStatistics';
import { formatShare } from './webshopStatistics';

/** The totals as tabs above the chart, in one card. The gray surface slides to the selected tab, like in STSegmentedControl. */
const props = defineProps<{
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

const trendIcons = { up: 'arrow-up', down: 'arrow-down', same: 'min' };

const model = defineModel<StatisticsMetric>({ required: true });

const list = useTemplateRef<HTMLElement>('list');
const tabs = ref<HTMLElement[]>([]);
const selectedIndex = computed(() => props.metrics.findIndex(metric => metric.id === model.value));
// Only one tab is a tab stop: the arrow keys move between the tabs
const tabIndex = computed(() => Math.max(0, selectedIndex.value));

const getTab = (index: number) => list.value?.children[index] as HTMLElement | undefined;

// The surface behind the selected tab
const indicator = ref<{ transform: string; width: string; height: string } | null>(null);
const animated = ref(false);

function updateIndicator(animate: boolean) {
    const tab = getTab(selectedIndex.value);
    const next = tab?.offsetWidth ? { transform: `translate(${tab.offsetLeft}px, ${tab.offsetTop}px)`, width: `${tab.offsetWidth}px`, height: `${tab.offsetHeight}px` } : null;
    if (next?.transform !== indicator.value?.transform || next?.width !== indicator.value?.width || next?.height !== indicator.value?.height) {
        animated.value = animate;
        indicator.value = next;
    }
}

onMounted(() => updateIndicator(false));
// Follows the tabs at once when they get another size or place
useResizeObserver(tabs, () => updateIndicator(false));
watch(selectedIndex, async () => {
    await nextTick();
    updateIndicator(true);
});

const onKeydown = useTabKeyboard({
    getCount: () => props.metrics.length,
    getTab,
    select: index => model.value = props.metrics[index].id,
});

/** The width of a text in em. A bit too wide, so it always fits. */
function getTextWidth(text: string) {
    return [...text].reduce((width, character) => width + (/\d/.test(character) ? 0.61 : /[.,\s]/.test(character) ? 0.29 : 0.68), 0);
}

/** The room in pixels for what is next to the value, with the space before it. */
function getSuffixWidth({ comparison, progress }: StatisticsMetricTab) {
    if (comparison) {
        return comparison.trend === 'same' || comparison.percentage === null ? 24 : 26 + getTextWidth(`${Math.abs(comparison.percentage)}%`) * 12;
    }
    return progress ? 24 + getTextWidth(formatShare(progress.share)) * 12 : 0;
}

/** The largest size at which every value still fits in its tab, together with the change next to it. All tabs have the same size. */
const valueSize = computed(() => `min(${props.metrics.map(metric => `(100cqi - ${Math.ceil(getSuffixWidth(metric))}px) / ${getTextWidth(metric.value).toFixed(2)}`).join(', ')})`);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.statistics-panel {
    container-type: inline-size;

    // The card runs from edge to edge there. With the padding of the tabs, their text lines up with the title of the page.
    @media (max-width: 600px) {
        margin-inline: -10px;
    }
}

.tabs {
    position: relative;
    // Keeps the surface behind the text of the tabs
    z-index: 0;
}

.indicator {
    position: absolute;
    z-index: -1;
    top: 0;
    left: 0;
    border-radius: $border-radius;
    background: $color-background-shade-darker;
    pointer-events: none;

    &.animated {
        transition: transform 0.25s ease, width 0.25s ease, height 0.25s ease;

        @media (prefers-reduced-motion: reduce) {
            transition: none;
        }
    }
}

.statistics-metrics {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 4px;

    @container (max-width: 650px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-auto-flow: row;
    }

    // Five numbers with a change need more room next to each other
    &:has(> :nth-child(5)) {
        @container (max-width: 760px) {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            grid-auto-flow: row;
        }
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

.metric {
    // The size of the number follows the width of its own tab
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

    &[aria-selected='true'] > .name {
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

.name {
    font-size: 13px;
    font-weight: $font-weight-semibold;
    line-height: 1.4;
}

.total {
    display: flex;
    align-items: center;
    gap: 7px;
    // Also for a smaller number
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

    &[data-trend='same'] > .icon {
        @include color-on-background($color-primary);
    }

    &[data-trend='up'] > .icon {
        @include color-on-background($color-success);
    }

    &[data-trend='down'] > .icon {
        @include color-on-background($color-error);
    }
}

.value {
    // Smaller in a narrow tab, and as small as needed for a long number with a change next to it
    --maximum-size: 24px;

    font-size: clamp(11px, var(--value-size), var(--maximum-size));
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

.detail {
    max-width: 100%;
    // Also without a text
    min-height: 18px;
    font-size: 12px;
    font-weight: $font-weight-medium;
    line-height: 1.5;
    color: $color-gray-text;

    > .description {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
}

.value-skeleton {
    --st-skeleton-width: 70px;
    --st-skeleton-height: 20px;

    vertical-align: middle;
}

.detail-skeleton {
    --st-skeleton-width: 90px;
    --st-skeleton-height: 10px;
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
