import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { formatShortMetric } from './formatStatistics';
import StatisticsMetrics from './StatisticsMetrics.vue';
import type { StatisticsMetricTab } from './StatisticsMetricTab';
import { StatisticsMetric } from './webshopStatistics';

const metrics: StatisticsMetricTab[] = [
    { id: StatisticsMetric.Revenue, name: 'Omzet', value: '€ 134.826', exactValue: '€ 134.825,80', comparison: { trend: 'up', percentage: 1694 } },
    { id: StatisticsMetric.Orders, name: 'Bestellingen', value: '5.000', comparison: { trend: 'same', percentage: 0 } },
    { id: StatisticsMetric.Items, name: 'Verkochte artikels', value: '12.624', comparison: { trend: 'up', percentage: null } },
    { id: StatisticsMetric.Average, name: 'Per bestelling', value: '€ 26,97', comparison: { trend: 'down', percentage: -46 } },
    { id: StatisticsMetric.Scans, name: 'Gescand', value: '8.593', progress: { share: 0.89, text: '89% gescand' } },
];

function renderMetrics(tooltip = vi.fn(), loading = false) {
    return render(StatisticsMetrics, {
        props: { metrics, modelValue: StatisticsMetric.Revenue, loading },
        slots: { default: () => null },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip } },
    });
}

/** The tooltips of the tabs. */
function getTexts(tooltip: ReturnType<typeof vi.fn>) {
    return new Set(tooltip.mock.calls.filter(([element]) => element.getAttribute('role') === 'tab').map(([, { value }]) => value));
}

test('shows the change without its sign, because the arrow already tells it', async () => {
    renderMetrics();
    const texts = ['1694%', '', '', '46%', '89%'];
    for (const [index, { name, value }] of metrics.entries()) {
        await expect.element(page.getByRole('tab', { name })).toHaveTextContent(`${name}${value}${texts[index]}`.trim());
    }
    await expect.element(page.getByRole('img', { name: 'Gelijk gebleven' })).toBeInTheDocument();
    await expect.element(page.getByRole('img', { name: 'Gedaald' })).toBeInTheDocument();
});

test('hovering a tab shows the amount with its cents when those are left out, or what the ring means', () => {
    const tooltip = vi.fn();
    renderMetrics(tooltip);
    expect(getTexts(tooltip)).toEqual(new Set(['€ 134.825,80', '89% gescand', undefined]));
});

test('hovering a tab shows no number that is still loading', () => {
    const tooltip = vi.fn();
    renderMetrics(tooltip, true);
    expect(getTexts(tooltip)).toEqual(new Set([undefined]));
});

test('only leaves out the cents of large amounts', () => {
    expect(formatShortMetric(54_718_4000, StatisticsMetric.Revenue)).toBe('€\u00A054.718');
    expect(formatShortMetric(9_999_5000, StatisticsMetric.Revenue)).toBe('€\u00A09.999,50');
    expect(formatShortMetric(54_718, StatisticsMetric.Orders)).toBe('54.718');
});

test('choosing a tab changes the metric', async () => {
    const { emitted } = renderMetrics();
    await page.getByRole('tab', { name: 'Bestellingen' }).click();
    expect(emitted()['update:modelValue']).toEqual([[StatisticsMetric.Orders]]);
});
