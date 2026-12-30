import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import { formatShortMetric } from './formatStatistics';
import StatisticsMetrics from './StatisticsMetrics.vue';
import type { StatisticsMetricTab } from './StatisticsMetricTab';
import { StatisticsMetric } from './webshopStatistics';

const metrics: StatisticsMetricTab[] = [
    { id: StatisticsMetric.Revenue, name: 'Omzet', value: '€ 134.826', exactValue: '€ 134.825,80', comparison: { trend: 'up', percentage: 1694 } },
    { id: StatisticsMetric.Orders, name: 'Bestellingen', value: '5.000', comparison: { trend: 'up', percentage: 3233 } },
    { id: StatisticsMetric.Items, name: 'Verkochte artikels', value: '12.624', comparison: { trend: 'up', percentage: 1703 } },
    { id: StatisticsMetric.Average, name: 'Per bestelling', value: '€ 26,97', comparison: { trend: 'down', percentage: -46 } },
    { id: StatisticsMetric.Scans, name: 'Gescand', value: '8.593', progress: { share: 0.89, text: '89% gescand' } },
];

function renderMetrics(width: number, tooltip = vi.fn()) {
    const metric = ref(StatisticsMetric.Revenue);
    const component = defineComponent(() => () => h('div', { style: `width: ${width}px` }, [
        h(StatisticsMetrics, { metrics, 'modelValue': metric.value, 'onUpdate:modelValue': value => metric.value = value }, { default: () => null }),
    ]));
    const { container } = render(component, { global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip } } });
    return { container, metric };
}

test.each([280, 320, 393, 600, 840, 920])('[Regression] a long number with its change stays inside its tab (%i px)', async (width) => {
    const { container } = renderMetrics(width);
    await document.fonts.ready;
    for (const tab of container.querySelectorAll('[role=tab]')) {
        const total = tab.querySelector('.total')!;
        const right = tab.getBoundingClientRect().right - parseFloat(getComputedStyle(tab).paddingRight);
        expect(Math.max(...[...total.children].map(child => child.getBoundingClientRect().right))).toBeLessThanOrEqual(right + 0.5);
    }
});

test('hovering a tab shows the amount with its cents when those are left out', () => {
    const tooltip = vi.fn();
    renderMetrics(900, tooltip);
    const texts = tooltip.mock.calls.filter(([element]) => element.getAttribute('role') === 'tab').map(([, { value }]) => value);
    expect(new Set(texts)).toEqual(new Set(['€ 134.825,80', undefined]));
});

test('only leaves out the cents of large amounts', () => {
    expect(formatShortMetric(54_718_4000, StatisticsMetric.Revenue)).toBe('€\u00A054.718');
    expect(formatShortMetric(9_999_5000, StatisticsMetric.Revenue)).toBe('€\u00A09.999,50');
    expect(formatShortMetric(54_718, StatisticsMetric.Orders)).toBe('54.718');
});

test('the arrow keys choose another tab', async () => {
    const { metric } = renderMetrics(900);
    (page.getByRole('tab', { name: 'Omzet' }).element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(metric.value).toBe(StatisticsMetric.Orders);
    await expect.element(page.getByRole('tab', { name: 'Bestellingen' })).toHaveFocus();
    await userEvent.keyboard('{Home}{ArrowLeft}');
    expect(metric.value).toBe(StatisticsMetric.Scans);
    await expect.element(page.getByRole('tab', { selected: true })).toHaveFocus();
});
