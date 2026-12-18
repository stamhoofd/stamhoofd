import { Column } from '#tables/classes/Column';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import TableDisplayMenu from '#tables/TableDisplayMenu.vue';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { SortItemDirection } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref, shallowReactive } from 'vue';

afterEach(() => {
    vi.restoreAllMocks();
});

async function showMenu(mobile = false, allowGrouping = false) {
    await page.viewport(mobile ? 390 : 1024, 800);
    vi.spyOn(Storage.keyValue, 'getItem').mockResolvedValue(null);
    vi.spyOn(Storage.keyValue, 'setItem').mockResolvedValue(undefined);
    const name = shallowReactive(new Column<string, string>({ id: 'name', name: 'Naam', getValue: row => row }));
    const number = shallowReactive(new Column<string, string>({ id: 'number', name: 'Nummer', getValue: row => row }));
    const status = new Column<string, string>({
        id: 'status', name: 'Status', allowSorting: false, getValue: row => row,
        compare: (a, b) => a.localeCompare(b),
        group: { getName: key => key, getFilter: key => ({ status: { $eq: key } }) },
    });
    const onSort = vi.fn();
    render(defineComponent({
        setup() {
            const listFields = [status];
            const preferences = useTableViewPreferences(crypto.randomUUID(), listFields, ref(mobile), { 'list-row': () => [] });
            return () => h(TableDisplayMenu<string>, {
                columns: [name, number], listFields, mobile, preferences, hasListRow: true, allowGrouping,
                sortBy: name, sortDirection: SortItemDirection.ASC, onSort,
            });
        },
    }), {
        global: {
            provide: { $context: { platform: { config: { featureFlags: ['table-list-view'] } }, organization: null } },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });
    const trigger = page.getByRole('button', { name: 'Weergave' });
    await trigger.click();
    return { trigger, onSort, name, number };
}

const field = (name: string) => page.getByRole('listbox').getByRole('option', { name });
const dropdown = (name: string) => page.getByRole('combobox', { name });

test('keeps list fields independent of column visibility when switching and reopening', async () => {
    const { trigger, onSort, name, number } = await showMenu();
    expect(field('Naam').query()).toBeNull();
    expect(dropdown('Groeperen op').query()).toBeNull();
    await field('Status').click();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
    await dropdown('Sorteren op').selectOptions('number');
    expect(onSort).toHaveBeenLastCalledWith(number, SortItemDirection.ASC);
    await dropdown('Volgorde rijen').selectOptions('DESC');
    expect(onSort).toHaveBeenLastCalledWith(name, SortItemDirection.DESC);
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    await field('Nummer').click();
    await expect.element(field('Naam')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');
    await trigger.click();
    await expect.element(field('Nummer')).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('radio', { name: 'Lijst' }).click();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
});

test('allows grouping on mobile without changing visible fields or exposing the mode switch', async () => {
    await showMenu(true, true);
    expect(page.getByRole('radiogroup').query()).toBeNull();
    await expect.element(dropdown('Volgorde groepen')).toBeDisabled();
    await dropdown('Groeperen op').selectOptions('status');
    await dropdown('Volgorde groepen').selectOptions('DESC');
    await expect.element(dropdown('Volgorde groepen')).toHaveValue('DESC');
    await expect.element(page.getByTestId('filter-active')).toBeVisible();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'true');
});
