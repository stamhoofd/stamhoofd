import { Column } from '#tables/classes/Column';
import { useTableViewPreferences } from '#tables/hooks/useTableViewPreferences';
import TableDisplayMenu from '#tables/TableDisplayMenu.vue';
import { getOrderListFields } from '#webshops/getOrderListFields';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { SortItemDirection } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref, shallowReactive } from 'vue';

afterEach(() => {
    vi.restoreAllMocks();
});

async function showMenu(mobile = false, extraColumns: Column<string, string>[] = [], groupable = false) {
    await page.viewport(mobile ? 390 : 1024, 800);
    vi.spyOn(Storage.keyValue, 'getItem').mockResolvedValue(null);
    vi.spyOn(Storage.keyValue, 'setItem').mockResolvedValue(undefined);
    const name = shallowReactive(new Column<string, string>({ id: 'name', name: 'Naam', getValue: row => row }));
    const number = shallowReactive(new Column<string, string>({ id: 'number', name: 'Nummer', getValue: row => row }));
    const status = new Column<string, string>({
        id: 'status', name: 'Status', allowSorting: false, getValue: row => row,
        compare: (a, b) => a.localeCompare(b),
        group: groupable ? { menuLabel: 'Bestelstatus', getName: key => key, getFilter: key => ({ status: { $eq: key } }) } : undefined,
    });
    const onSort = vi.fn();
    const pop = vi.fn();
    render(defineComponent({
        setup() {
            const listFields = [status, ...extraColumns];
            const preferences = useTableViewPreferences(crypto.randomUUID(), listFields, ref(mobile), { 'list-row': () => [] });
            return () => h(TableDisplayMenu<string>, {
                columns: [name, number, ...extraColumns], listFields, mobile, preferences, hasListRow: true,
                sortBy: name, sortDirection: SortItemDirection.ASC, onSort,
            });
        },
    }), {
        global: {
            provide: {
                $context: { platform: { config: { featureFlags: ['table-list-view'] } }, organization: null },
                reactive_navigation_can_pop: true,
                reactive_navigation_pop: pop,
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isPhone: mobile } as any },
        },
    });
    const trigger = page.getByRole('button', { name: 'Weergave' });
    await trigger.click();
    return { trigger, onSort, name, number, pop };
}

const field = (name: string) => page.getByRole('listbox').getByRole('option', { name, exact: true });
const dropdown = (name: string) => page.getByRole('combobox', { name });

test.each([false, true])('names the display menu without a redundant heading or confirmation button (mobile: %s)', async (mobile) => {
    await showMenu(mobile);
    const dialog = page.getByRole('dialog', { name: 'Weergave' });
    await expect.element(dialog.getByRole('listbox', { name: 'Weergave' })).toBeVisible();
    if (mobile) {
        expect(dialog.element().getBoundingClientRect().width).toBe(390);
    }
    expect(dialog.getByRole('heading', { name: 'Weergave' }).query()).toBeNull();
    expect(dialog.getByRole('button', { name: 'Klaar' }).query()).toBeNull();
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
});

test.each([false, true])('can dismiss the menu from inside and return focus to the trigger (mobile: %s)', async (mobile) => {
    const label = 'Welke allergieën of dieetwensen moeten we kennen?';
    const { trigger } = await showMenu(mobile, [question(label, true)]);
    const dialog = page.getByRole('dialog', { name: 'Weergave' });
    if (!mobile) {
        await dialog.getByRole('radio', { name: 'Kolommen' }).click();
    }
    const last = field(label);
    const close = dialog.getByRole('button', { name: 'Sluiten' });
    const button = close.element() as HTMLButtonElement;
    expect(getComputedStyle(button).clipPath).not.toBe('none');
    (dialog.getByRole('listbox').element() as HTMLElement).focus();
    await userEvent.keyboard('{Tab}');
    await expect.element(close).toHaveFocus();
    expect(getComputedStyle(button).clipPath).toBe('none');
    expect(button.getBoundingClientRect().top).toBeGreaterThanOrEqual(last.element().getBoundingClientRect().bottom);
    await userEvent.keyboard('{Enter}');
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
});

test('returns focus after opening without focusing the display button', async () => {
    const { trigger } = await showMenu();
    await userEvent.keyboard('{Escape}');
    const button = trigger.element() as HTMLButtonElement;
    button.blur();
    button.click();
    await expect.element(page.getByRole('dialog')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveFocus();
});

test('keeps list fields independent of column visibility when switching and reopening', async () => {
    const { trigger, onSort, name, number } = await showMenu();
    const sheet = page.getByRole('dialog').element().getBoundingClientRect();
    const control = page.getByRole('radiogroup').element().getBoundingClientRect();
    const label = page.getByText('Sorteren op', { exact: true }).element().getBoundingClientRect();
    expect(control.height).toBe(28);
    expect.soft(control.top - sheet.top).toBeCloseTo(control.left - sheet.left);
    expect.soft(label.top - control.bottom).toBeGreaterThanOrEqual(12);
    expect(page.getByTestId('sheet-handle').query()).toBeNull();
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

test('does not expose navigation back from the display menu', async () => {
    const { pop } = await showMenu();
    expect(page.getByRole('button', { name: 'Terug' }).query()).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(pop).not.toHaveBeenCalled();
});

test('drags the phone menu down by its handle and restores focus without navigating', async () => {
    const { trigger, pop } = await showMenu(true);
    const dialog = page.getByRole('dialog', { name: 'Weergave' });
    const handle = dialog.getByTestId('sheet-handle');
    await expect.element(handle).toBeVisible();
    const sheet = dialog.element().getBoundingClientRect();
    const bar = handle.element().getBoundingClientRect();
    expect(bar.width).toBe(36);
    expect(bar.height).toBe(5);
    expect(bar.left + bar.width / 2).toBeCloseTo(sheet.left + sheet.width / 2);
    const band = handle.element().parentElement!.getBoundingClientRect();
    const label = page.getByText('Sorteren op', { exact: true }).element().getBoundingClientRect();
    expect(label.top - band.bottom).toBeCloseTo(8);
    await userEvent.dragAndDrop(handle, dialog, { targetPosition: { x: 180, y: 380 } });
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
    expect(pop).not.toHaveBeenCalled();
});

test('opens above the mobile list and restores focus on Escape without navigating', async () => {
    const { trigger, pop } = await showMenu(true);
    expect(page.getByRole('dialog', { name: 'Weergave' }).element().matches(':modal')).toBe(true);
    expect(page.getByRole('radiogroup').query()).toBeNull();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveFocus();
    expect(pop).not.toHaveBeenCalled();
});

function question(name: string, enabled: boolean) {
    return shallowReactive(new Column<string, string>({ name, enabled, allowSorting: false, getValue: row => row }));
}

test('keeps two questions named Kleur independently selectable', async () => {
    await showMenu(false, [question('Kleur', true), question('Kleur', false)]);
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    const first = field('Kleur (1)');
    const second = field('Kleur (2)');
    expect(first.element().querySelector('.count')?.textContent).toBe('1');
    expect(second.element().querySelector('.count')?.textContent).toBe('2');
    expect(second.element().getAttribute('aria-checked')).toBe('false');
    await second.click();
    await first.click();
    await expect.element(first).toHaveAttribute('aria-checked', 'false');
    await expect.element(second).toHaveAttribute('aria-checked', 'true');
});

test('keeps duplicate field numbers stable across reordered columns and list mode', async () => {
    const first = shallowReactive(new Column<string, string>({ id: 'a', name: 'Kleur', enabled: false, getValue: row => row }));
    const second = shallowReactive(new Column<string, string>({ id: 'b', name: 'Kleur', enabled: false, getValue: row => row }));
    const { trigger } = await showMenu(false, [first, second]);
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    await field('Kleur (2)').click();
    expect(second.enabled).toBe(true);
    await userEvent.keyboard('{Escape}');
    second.index = 1;
    first.index = 2;
    await trigger.click();
    await expect.element(field('Kleur (2)')).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radio', { name: 'Lijst' }).click();
    await field('Kleur (2)').click();
    await expect.element(field('Kleur (2)')).toHaveAttribute('aria-checked', 'true');
    await expect.element(field('Kleur (1)')).toHaveAttribute('aria-checked', 'false');
});

test('keeps duplicate numbers in view even for truncated questions on a phone', async () => {
    const label = 'Welke kleur zouden jullie het liefst willen voor de nieuwe kamptrui van dit jaar?';
    await showMenu(true, [question(label, true), question(label, false)]);
    const option = field(label + ' (2)').element();
    const number = option.querySelector('.count')!;
    expect(number.textContent).toBe('2');
    expect(number.getBoundingClientRect().right).toBeLessThanOrEqual(option.getBoundingClientRect().right);
    expect(number.getBoundingClientRect().width).toBeGreaterThan(0);
});

test('preserves literal placeholders in duplicate questions across layouts', async () => {
    const name = 'Kleur {index}';
    const questions = ['first', 'second'].map(id => new Column<string, string>({ id, name, allowSorting: false, getValue: row => row }));
    await showMenu(false, questions);
    for (const layout of ['Kolommen', 'Lijst']) {
        await page.getByRole('radio', { name: layout }).click();
        expect.soft(field('Kleur {index} (1)').elements()).toHaveLength(1);
        expect.soft(field('Kleur {index} (2)').elements()).toHaveLength(1);
    }
});

test.each(['Kleur (1)', 'Kleur  (1)'])('reserves %s when numbering duplicates', async (reserved) => {
    await showMenu(false, [question('Kleur', true), question('Kleur', false), question(reserved, true)]);
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    expect(field('Kleur (1)').elements()).toHaveLength(1);
    expect(field('Kleur (2)').elements()).toHaveLength(1);
    expect(field('Kleur (3)').elements()).toHaveLength(1);
});

test('keeps webshop questions numbered consistently when only the list calls the order number Nummer', async () => {
    await page.viewport(1024, 800);
    vi.spyOn(Storage.keyValue, 'getItem').mockResolvedValue(null);
    vi.spyOn(Storage.keyValue, 'setItem').mockResolvedValue(undefined);
    const column = (id: string, name: string) => shallowReactive(new Column<PrivateOrderWithTickets, string>({ id, name, getValue: row => row.id }));
    const first = column('question-a', 'Nummer');
    const second = column('question-b', 'Nummer');
    const number = column('number', '#');
    const columns = [number, first, second, column('timeSlotTime', 'Tijdstip')];
    const listFields = getOrderListFields(columns);
    render(defineComponent({
        setup() {
            const preferences = useTableViewPreferences(crypto.randomUUID(), listFields, ref(false), { 'list-row': () => [] });
            return () => h(TableDisplayMenu<PrivateOrderWithTickets>, {
                columns, listFields, mobile: false, preferences, hasListRow: true,
                sortBy: number, sortDirection: SortItemDirection.ASC,
            });
        },
    }), {
        global: {
            provide: {
                $context: { platform: { config: { featureFlags: ['table-list-view'] } }, organization: null },
                reactive_navigation_can_pop: true,
                reactive_navigation_pop: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isPhone: false } as any },
        },
    });
    const trigger = page.getByRole('button', { name: 'Weergave' });
    await trigger.click();
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    expect.soft(field('Tijdstip').elements()).toHaveLength(1);
    await field('Nummer (2)').click();
    expect(second.enabled).toBe(false);
    await userEvent.keyboard('{Escape}');
    second.index = 1;
    first.index = 2;
    await trigger.click();
    await expect.element(field('Nummer (2)')).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('radio', { name: 'Lijst' }).click();
    expect.soft(field('Tijdstip').elements()).toHaveLength(1);
    const options = page.getByRole('listbox').getByRole('option', { name: /^Nummer/ });
    await expect.element(options.last()).toHaveAccessibleName('Nummer (2)');
    await expect.element(options.first()).toHaveAccessibleName('Nummer (3)');
});

test('counts a question and a built-in column with the same id separately', async () => {
    await showMenu(false, [question('number', true)]);
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    await field('Naam').click();
    expect(field('Nummer').element().getAttribute('aria-disabled')).toBeNull();
    await field('Nummer').click();
    await expect.element(field('Nummer')).toHaveAttribute('aria-checked', 'false');
    await expect.element(field('number')).toHaveAttribute('aria-checked', 'true');
    await expect.element(field('number')).toHaveAttribute('aria-disabled', 'true');
});

test('keeps grouping independent of visible fields and row order, only in list mode', async () => {
    const { trigger, onSort } = await showMenu(false, [], true);
    const group = dropdown('Groeperen op');
    const direction = dropdown('Volgorde groepen');
    await expect.element(group).toHaveValue('');
    await expect.element(direction).toBeDisabled();
    await field('Status').click();
    await expect.element(group.getByRole('option', { name: 'Bestelstatus' })).toBeInTheDocument();
    await group.selectOptions('status');
    await expect.element(direction).toHaveValue('ASC');
    await expect.element(direction.getByRole('option', { name: 'Oplopend' })).toBeInTheDocument();
    await expect.element(direction.getByRole('option', { name: 'Aflopend' })).toBeInTheDocument();
    await direction.selectOptions('DESC');
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
    await expect.element(dropdown('Volgorde rijen')).toHaveValue('ASC');
    expect(onSort).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveAttribute('aria-description', 'Groepering actief');
    await trigger.click();
    await expect.element(direction).toHaveValue('DESC');
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    await expect.element(group).toBeDisabled();
    await expect.element(group).toHaveValue('');
    await expect.element(direction).toBeDisabled();
    await page.getByRole('radio', { name: 'Lijst' }).click();
    await expect.element(group).toHaveValue('status');
    await expect.element(direction).toHaveValue('DESC');
    await group.selectOptions('');
    await expect.element(direction).toBeDisabled();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('button', { name: 'Klaar' }).click();
    expect(trigger.element().hasAttribute('aria-description')).toBe(false);
});
