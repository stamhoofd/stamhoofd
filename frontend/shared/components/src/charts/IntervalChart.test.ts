import { Chart } from 'chart.js';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import IntervalChart from './IntervalChart.vue';

const props = {
    label: 'Toneel 2027',
    labels: ['1 jan', '2 jan', '3 jan'],
    titles: ['Vrijdag 1 januari', 'Zaterdag 2 januari', 'Zondag 3 januari'],
    values: [10, 30, null],
    maximum: undefined as number | undefined,
    compare: null as { label: string; values: (number | null)[] } | null,
    animated: false,
    format: (value: number) => `${value} tickets`,
    formatAxis: (value: number) => `${value}`,
};

function getChart() {
    return Chart.getChart(page.getByRole('img').element() as HTMLCanvasElement);
}

test('draws the values and those that are compared with', async () => {
    const { rerender, unmount } = render(IntervalChart, { props });
    await expect.element(page.getByRole('img', { name: 'Toneel 2027' })).toBeInTheDocument();
    const chart = getChart()!;
    expect(chart.data.datasets[0].data).toEqual([10, 30, null]);
    expect(chart.scales.y.max).toBeGreaterThanOrEqual(30);

    await rerender({ compare: { label: 'Toneel 2026', values: [20, 50, 60] }, maximum: 100 });
    await expect.element(page.getByRole('img', { name: 'Toneel 2027, Toneel 2026' })).toBeInTheDocument();
    expect(getChart()!.data.datasets.map(({ data }) => data)).toEqual([[10, 30, null], [20, 50, 60]]);
    expect(getChart()!.scales.y.max).toBe(100);

    const last = getChart()!;
    const destroy = vi.spyOn(last, 'destroy');
    await unmount();
    expect(destroy).toHaveBeenCalled();
});

test('[Regression] the same values in a new list do not draw the chart again', async () => {
    const { rerender } = render(IntervalChart, { props });
    const chart = getChart()!;
    const update = vi.spyOn(chart, 'update');
    await rerender({ values: [...props.values], titles: [...props.titles] });
    expect(getChart()).toBe(chart);
    expect(update).not.toHaveBeenCalled();
    await rerender({ values: [10, 40, null] });
    expect(getChart()!.data.datasets[0].data).toEqual([10, 40, null]);
});
