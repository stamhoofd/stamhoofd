import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import StatisticsRangeMenu from './StatisticsRangeMenu.vue';

function renderMenu(start: string, end: string) {
    const choose = vi.fn();
    const range = { label: 'Eigen periode', initial: { start: new Date(start), end: new Date(end) }, max: new Date('2027-12-31T12:00:00Z'), choose };
    render(StatisticsRangeMenu, {
        props: { range },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip: () => {} } },
    });
    return { choose, range, submit: page.getByRole('button', { name: 'Toepassen' }) };
}

test('chooses the dates', async () => {
    const { choose, range, submit } = renderMenu('2027-01-10T12:00:00Z', '2027-01-20T12:00:00Z');
    await submit.click();
    expect(choose).toHaveBeenCalledExactlyOnceWith(range.initial);
});

test('explains why the end cannot be before the start', async () => {
    const { choose, submit } = renderMenu('2027-01-20T12:00:00Z', '2027-01-10T12:00:00Z');
    const error = page.getByText('De einddatum ligt voor de begindatum');
    await expect.element(error).not.toBeInTheDocument();
    await submit.click();
    await expect.element(error).toBeInTheDocument();
    expect(choose).not.toHaveBeenCalled();
});
