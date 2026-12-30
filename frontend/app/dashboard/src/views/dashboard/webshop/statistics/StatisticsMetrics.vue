<template>
    <STCard size="small" class="statistics-card">
        <div class="statistics-panel">
            <div class="tabs">
                <div ref="list" class="statistics-metrics" role="tablist" :aria-label="$t('Cijfers')">
                    <button
                        v-for="(metric, index) of metrics"
                        :key="metric.id"
                        ref="tabs"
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
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { useResizeObserver } from '@stamhoofd/ui/hooks/useResizeObserver.ts';
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import StatisticsRing from './StatisticsRing.vue';
import type { StatisticsMetric } from './webshopStatistics';

/** The totals as tabs above the chart, in one card. The gray surface slides to the selected tab, like in STSegmentedControl. */
const props = defineProps<{
    metrics: {
        id: StatisticsMetric;
        name: string;
        value: string;
        /** The change since what it is compared with. The percentage is null when that was zero. */
        comparison?: { trend: 'up' | 'down' | 'same'; percentage: number | null };
        /** A ring after the value, such as the part of the tickets that is scanned. */
        progress?: { share: number; text: string };
        /** The earlier value in a comparison, or something else about the total. */
        detail?: string;
        /** Below the earlier value in a comparison, such as what still has to be paid. */
        secondDetail?: string;
        testId?: string;
        detailTestId?: string;
    }[];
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

function onKeydown(event: KeyboardEvent, index: number) {
    // Leave shortcuts such as Alt + arrow left (back) to the browser
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }
    const count = props.metrics.length;
    let next: number;
    switch (event.key) {
        case 'ArrowLeft':
            next = (index - 1 + count) % count;
            break;
        case 'ArrowRight':
            next = (index + 1) % count;
            break;
        case 'Home':
            next = 0;
            break;
        case 'End':
            next = count - 1;
            break;
        default:
            return;
    }
    event.preventDefault();
    getTab(next)?.focus();
    model.value = props.metrics[next].id;
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

// From edge to edge on a phone, with only a line at the top, so the chart gets as much room as possible
.st-card.statistics-card {
    @media (max-width: 600px) {
        width: auto;
        margin-inline: calc(-1 * var(--st-horizontal-padding, 40px));
        // With the padding of the tabs, their text lines up with the title of the page
        padding: 12px 5px 0;
        border-width: $border-width-thin 0 0;
        border-radius: 0;
        box-shadow: none;
    }
}

.statistics-panel {
    container-type: inline-size;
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
    font-size: 24px;
    font-weight: $font-weight-semibold;
    line-height: 1.4;
    white-space: nowrap;
    color: $color-dark;

    // Leaves room for the change next to it, without the padding of the tab
    @container (max-width: 175px) {
        font-size: 20px;
    }

    @container (max-width: 130px) {
        font-size: 18px;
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
