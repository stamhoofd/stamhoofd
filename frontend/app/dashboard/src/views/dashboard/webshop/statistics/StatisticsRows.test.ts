import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import StatisticsRows from './StatisticsRows.vue';

const rows = Array.from({ length: 12 }, (_, index) => ({ id: String(index), name: `Rij ${index + 1}`, amount: 12 - index }));

function renderRows(props: Partial<InstanceType<typeof StatisticsRows>['$props']>) {
    return render(StatisticsRows, {
        props: { rows, formatAmount: String, ...props },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any }, directives: { tooltip: () => {} } },
    });
}

test('shows the other rows behind a button, and the keyboard continues from there', async () => {
    renderRows({ limit: 5, selectable: true });
    const row = page.getByTestId('statistics-product-row');
    expect(row.elements()).toHaveLength(5);
    (page.getByTestId('statistics-show-all').element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => row.elements().length).toBe(12);
    await expect.element(page.getByTestId('statistics-show-all')).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(row.elements()[4]);
});

test('has no button when all rows fit', async () => {
    renderRows({ limit: 12 });
    expect(page.getByTestId('statistics-product-row').elements()).toHaveLength(12);
    await expect.element(page.getByTestId('statistics-show-all')).not.toBeInTheDocument();
});

test('an article with prices has separate buttons for the article and each price', async () => {
    const onSelect = vi.fn();
    const onSelectPrice = vi.fn();
    const row = { id: 'a', name: 'Toegang', amount: 3, hasPrices: true, children: [{ id: 'child', name: 'Kind', amount: 1, price: 5_0000 }, { id: 'adult', name: 'Volwassene', amount: 2, price: 20_0000 }] };
    renderRows({ rows: [row], selectable: true, onSelect, onSelectPrice });
    await page.getByRole('button', { name: 'Toegang', exact: true }).click();
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(row);
    await page.getByTestId('statistics-price').filter({ hasText: 'Kind' }).click();
    expect(onSelectPrice).toHaveBeenCalledExactlyOnceWith({ id: 'child', name: 'Toegang (Kind)' });
    expect(onSelect).toHaveBeenCalledOnce();
});
