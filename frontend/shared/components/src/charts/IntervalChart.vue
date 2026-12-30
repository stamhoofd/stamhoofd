<template>
    <div class="interval-chart">
        <span ref="colors" class="colors" aria-hidden="true"><i class="primary" /><i class="fill-start" /><i class="fill-end" /><i class="compare" /><i class="text" /><i class="grid" /><i class="cursor-line" /><i class="surface" /><i class="dark" /><i class="tooltip" /><i class="border" /></span>
        <div class="canvas">
            <canvas ref="canvas" role="img" :aria-label="[...new Set([name, label, compare?.label])].filter(Boolean).join(', ')" />
        </div>
    </div>
</template>

<script lang="ts" setup>
import { CategoryScale, Chart, Filler, LinearScale, LineController, LineElement, PointElement, Tooltip } from 'chart.js';
import type { ChartConfiguration, ChartDataset, Plugin, Point, Scale, ScriptableContext, TooltipItem } from 'chart.js';
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';

const props = withDefaults(defineProps<{
    /** What the values are, such as “Omzet”, for screen readers. */
    name?: string;
    /** Name of the drawn values, such as “2026”. */
    label: string;
    /** Short names of the intervals, below the axis. */
    labels: string[];
    /** Full names of the intervals, in the tooltip. */
    titles: string[];
    /** Null is not drawn, such as a day that still has to come. */
    values: (number | null)[];
    /** The end of the axis, with five steps below it. Defaults to a round number above the highest value. */
    maximum?: number;
    compare?: { label: string; values: (number | null)[] } | null;
    format: (value: number) => string;
    formatAxis: (value: number) => string;
    /** Moves to the next values. Turn it off for values that change without the user asking for others, such as while loading. */
    animated?: boolean;
}>(), {
    name: undefined,
    maximum: undefined,
    compare: null,
    animated: true,
});

Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Filler, Tooltip);

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const colors = useTemplateRef<HTMLElement>('colors');
let chart: Chart | null = null;
let theme: ReturnType<typeof readColors>;

const fontFamily = 'Metropolis, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** The colors of the theme as the browser computes them, because a canvas cannot read CSS variables. */
function readColors() {
    const [primary, fillStart, fillEnd, compare, text, grid, cursorLine, surface, dark, tooltip, border] = [...colors.value!.children].map(element => getComputedStyle(element).color);
    return { primary, fillStart, fillEnd, compare, text, grid, cursorLine, surface, dark, tooltip, border };
}

/** The room a point needs around the chart. The canvas is this much wider on the left, see the styles. */
const pointSpace = 6;

/** A line at the interval below the pointer. */
const cursor: Plugin = {
    id: 'cursor',
    beforeDatasetsDraw(chart) {
        const active = chart.tooltip?.getActiveElements()[0];
        if (!active) {
            return;
        }
        const { ctx, chartArea } = chart;
        ctx.save();
        ctx.fillStyle = theme.cursorLine;
        ctx.fillRect(active.element.x - 0.5, chartArea.top, 1, chartArea.bottom - chartArea.top);
        ctx.restore();
    },
};

/**
 * Straightens the line a little when it has more points, because many small curves look restless. Shortens the curves that the
 * monotone mode calculates on every draw, so the line still never passes the values.
 */
const straighten: Plugin = {
    id: 'straighten',
    beforeDatasetsDraw(chart) {
        // 100% up to 14 points, about 85% for a month and 50% for a year
        const smoothness = Math.min(1, (14 / props.values.length) ** 0.2);
        for (const { dataset } of chart.getSortedVisibleDatasetMetas()) {
            const line = dataset as unknown as LineElement;
            line.updateControlPoints(chart.chartArea);
            for (const point of line.points as (Point & Record<'cp1x' | 'cp1y' | 'cp2x' | 'cp2y', number>)[]) {
                point.cp1x = point.x + (point.cp1x - point.x) * smoothness;
                point.cp1y = point.y + (point.cp1y - point.y) * smoothness;
                point.cp2x = point.x + (point.cp2x - point.x) * smoothness;
                point.cp2y = point.y + (point.cp2y - point.y) * smoothness;
            }
        }
    },
};

/** Keeps the labels that fit, always with the first and the last one. */
function skipLabels(axis: Scale, font: string) {
    const last = axis.ticks.length - 1;
    axis.ctx.save();
    axis.ctx.font = font;
    const labelWidth = Math.max(...props.labels.map(label => axis.ctx.measureText(label).width));
    axis.ctx.restore();
    // The first and last label start or end at their point, the others are centered below it
    const minimum = Math.max(1, Math.ceil((labelWidth * 1.5 + 14) / (axis.width / last)));
    // Prefer a step that ends exactly at the first label
    let step = minimum;
    while (last % step && step < minimum * 2) {
        step++;
    }
    step = last % step ? minimum : step;

    const indexes = new Set<number>([last]);
    for (let index = last - step; index >= minimum; index -= step) {
        indexes.add(index);
    }
    if (last >= minimum) {
        indexes.add(0);
    }
    axis.ticks = axis.ticks.filter((_, index) => indexes.has(index));
}

/** From left to right, from the primary to the secundary color. */
function getFill({ chart: { ctx, chartArea } }: ScriptableContext<'line'>) {
    // Without a size before the first layout
    if (!chartArea) {
        return 'transparent';
    }
    const gradient = ctx.createLinearGradient(chartArea.left, 0, chartArea.right, 0);
    gradient.addColorStop(0, theme.fillStart);
    gradient.addColorStop(1, theme.fillEnd);
    return gradient;
}

function getDatasets(): ChartDataset<'line'>[] {
    const last = props.values.findLastIndex(value => value !== null);
    const series = [
        { label: props.label, values: props.values, color: theme.primary, main: true },
        ...(props.compare ? [{ label: props.compare.label, values: props.compare.values, color: theme.compare, main: false }] : []),
    ];
    return series.map(({ label, values, color, main }) => ({
        type: 'line',
        label,
        data: values,
        borderColor: color,
        borderWidth: main ? 2 : 1.5,
        borderJoinStyle: 'round',
        borderCapStyle: 'round',
        // Smooth, without passing the values
        cubicInterpolationMode: 'monotone',
        // Continues over intervals without a value
        spanGaps: true,
        // Shows points on the edge as a whole
        clip: pointSpace,
        fill: main,
        backgroundColor: getFill,
        // The last value stands out: the other line can continue after it
        pointRadius: ({ dataIndex }) => main && dataIndex === last ? 3 : 0,
        pointHoverRadius: 4,
        pointBackgroundColor: color,
        pointBorderWidth: 0,
        pointHoverBackgroundColor: color,
        pointHoverBorderColor: theme.surface,
        pointHoverBorderWidth: 2,
        order: main ? 0 : 1,
    }));
}

function draw() {
    // New values that come in by themselves do not close the tooltip under the mouse
    const active = props.animated ? [] : chart?.getActiveElements().map(({ datasetIndex, index }) => ({ datasetIndex, index })).filter(({ datasetIndex, index }) => index < props.labels.length && (datasetIndex === 0 || props.compare)) ?? [];
    const position = { x: chart?.tooltip?.caretX ?? 0, y: chart?.tooltip?.caretY ?? 0 };
    chart?.destroy();
    if (!canvas.value) {
        return;
    }
    theme = readColors();
    const font = { family: fontFamily, size: 11, weight: '500' };
    chart = new Chart(canvas.value, {
        data: { labels: props.labels, datasets: getDatasets() },
        plugins: [straighten, cursor],
        options: {
            maintainAspectRatio: false,
            animation: { duration: !props.animated || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250 },
            interaction: { mode: 'index', intersect: false },
            layout: { padding: { top: 5, left: pointSpace } },
            scales: {
                y: {
                    position: 'right',
                    beginAtZero: true,
                    suggestedMax: 1,
                    max: props.maximum,
                    border: { display: false },
                    // No line at zero
                    grid: { color: ({ tick }: { tick?: { value: number } }) => tick?.value === 0 ? 'transparent' : theme.grid, drawBorder: false, drawTicks: false },
                    ticks: { color: theme.text, font, maxTicksLimit: 6, stepSize: props.maximum && props.maximum / 5, padding: 5, crossAlign: 'far', precision: 0, callback: (value: number | string) => props.formatAxis(Number(value)) },
                },
                x: {
                    // The distance to the labels. The padding of the ticks would also move the first point to the right.
                    grid: { display: false, drawBorder: false, tickLength: 12 },
                    ticks: { color: theme.text, font, align: 'inner', maxRotation: 0, autoSkip: false, padding: 0 },
                    afterBuildTicks: (axis: Scale) => skipLabels(axis, `${font.weight} ${font.size}px ${font.family}`),
                },
            },
            plugins: {
                tooltip: {
                    padding: 12,
                    caretPadding: 15,
                    backgroundColor: theme.tooltip,
                    borderColor: theme.border,
                    borderWidth: 1,
                    titleColor: theme.dark,
                    bodyColor: theme.dark,
                    cornerRadius: 10,
                    caretSize: 0,
                    usePointStyle: true,
                    boxWidth: 8,
                    boxHeight: 8,
                    boxPadding: 6,
                    displayColors: !!props.compare,
                    titleFont: { family: fontFamily, size: 13, weight: '600' },
                    bodyFont: { family: fontFamily, size: 13, weight: '500' },
                    callbacks: {
                        title: (items: TooltipItem<'line'>[]) => props.titles[items[0]?.dataIndex] ?? '',
                        label: (context: TooltipItem<'line'>) => props.format(context.parsed.y) + (props.compare ? `  ${context.dataset.label}` : ''),
                        labelColor: (context: TooltipItem<'line'>) => ({ borderColor: 'transparent', backgroundColor: context.datasetIndex === 0 ? theme.primary : theme.compare }),
                    },
                },
            },
        },
    } as unknown as ChartConfiguration);
    if (active.length) {
        chart.setActiveElements(active);
        chart.tooltip?.setActiveElements(active, position);
        chart.update('none');
    }
}

const darkMode = matchMedia('(prefers-color-scheme: dark)');
onMounted(() => {
    draw();
    darkMode.addEventListener('change', draw);
});
onBeforeUnmount(() => {
    darkMode.removeEventListener('change', draw);
    chart?.destroy();
});

// By content: the same values in a new array would play the animation again
watch(() => JSON.stringify([props.label, props.titles, props.values, props.compare, props.maximum]), draw);
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.colors {
    position: absolute;
    visibility: hidden;
}

.primary {
    @include color-on-background($color-primary);
}

.fill-start {
    @include color-on-background($color-primary, --fill-color);
    color: color-mix(in srgb, var(--fill-color) 9%, transparent);
}

.fill-end {
    color: color-mix(in srgb, #{$color-secundary} 5%, transparent);
}

.dark {
    color: $color-dark;
}

.tooltip {
    color: $color-background-shade-darker;
}

.border {
    color: $color-border-shade;
}

.compare {
    color: $color-gray-5;
}

.text {
    color: $color-gray-text;
}

.grid {
    color: $color-background-shade-darker;
}

.cursor-line {
    color: $color-border;
}

.surface {
    color: $color-background;
}

// Fills the height of the parent
.interval-chart {
    height: 100%;
}

.canvas {
    position: relative;
    // The first point is on the left edge, with room to show it as a whole
    margin-left: -6px;
    height: 100%;
}
</style>
