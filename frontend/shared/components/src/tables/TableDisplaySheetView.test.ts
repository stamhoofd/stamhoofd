import '@stamhoofd/scss/components/inputs.scss';
import { Column } from '#tables/classes/Column';
import { getOrderListFields } from '#webshops/getOrderListFields';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { shallowReactive } from 'vue';
import { openTableDisplay } from '../../tests/helpers/openTableDisplay';

afterEach(() => {
    vi.restoreAllMocks();
});

async function showMenu(mobile = false, extraColumns: Column<string, string>[] = [], groupable = false) {
    const name = shallowReactive(new Column<string, string>({ id: 'name', name: 'Naam', getValue: row => row }));
    const number = shallowReactive(new Column<string, string>({ id: 'number', name: 'Nummer', getValue: row => row }));
    const status = new Column<string, string>({
        id: 'status', name: 'Status', allowSorting: false, getValue: row => row,
        compare: (a, b) => a.localeCompare(b),
        group: groupable ? { menuLabel: 'Bestelstatus', getName: key => key, getFilter: key => ({ status: { $eq: key } }) } : undefined,
    });
    const table = await openTableDisplay<string>({
        columns: [name, number, ...extraColumns], listFields: [status, ...extraColumns],
        sortBy: name, sortDirection: SortItemDirection.ASC, mobile,
    });
    return { ...table, name, number };
}

const field = (name: string) => page.getByRole('listbox').getByRole('option', { name, exact: true });
const dropdown = (name: string) => page.getByRole('combobox', { name });
/** The order opens its own menu with an icon per direction. */
const order = (name: string) => page.getByRole('button', { name: new RegExp('^' + name) });

async function chooseOrder(name: string, label: string) {
    await order(name).click();
    await page.getByRole('option', { name: label, exact: true }).click();
    await expect.element(order(name)).toHaveTextContent(label);
}

test('keeps list fields independent of column visibility when switching and reopening', async () => {
    const { trigger, onSort, number } = await showMenu();
    const sheet = document.querySelector('.positionable-sheet > div:first-child')!.getBoundingClientRect();
    const control = page.getByRole('radiogroup').element().getBoundingClientRect();
    const label = page.getByText('Sorteren op', { exact: true }).element().getBoundingClientRect();
    expect.soft(control.height).toBe(38);
    expect.soft(control.top - sheet.top).toBeGreaterThanOrEqual(20);
    expect.soft(label.top - control.bottom).toBeGreaterThanOrEqual(20);
    expect(page.getByTestId('sheet-handle').query()).toBeNull();
    expect(field('Naam').query()).toBeNull();
    expect(dropdown('Groeperen op').query()).toBeNull();
    await field('Status').click();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
    await dropdown('Sorteren op').selectOptions('number');
    expect(onSort).toHaveBeenLastCalledWith(number, SortItemDirection.ASC);
    await expect.element(dropdown('Sorteren op')).toHaveValue('number');
    await chooseOrder('Volgorde rijen', 'Hoogste eerst');
    expect(onSort).toHaveBeenLastCalledWith(number, SortItemDirection.DESC);
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    await field('Nummer').click();
    await expect.element(field('Naam')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Escape}');
    await trigger.click();
    await expect.element(field('Nummer')).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('radio', { name: 'Lijst' }).click();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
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

test('keeps webshop questions numbered consistently next to the order number', async () => {
    const column = (id: string, name: string) => shallowReactive(new Column<PrivateOrderWithTickets, string>({ id, name, getValue: row => row.id }));
    const first = column('question-a', 'Nummer');
    const second = column('question-b', 'Nummer');
    const number = column('number', 'Bestelnummer');
    const columns = [number, first, second, column('timeSlotTime', 'Tijdstip')];
    const listFields = getOrderListFields(columns);
    const { trigger } = await openTableDisplay({ columns, listFields, sortBy: number, sortDirection: SortItemDirection.ASC });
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
    await expect.element(options.first()).toHaveAccessibleName('Nummer (1)');
    expect.soft(field('Bestelnummer').elements()).toHaveLength(1);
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

test('spaces the two rows of labelled display fields and leaves room for their values', async () => {
    await showMenu(false, [], true);
    await dropdown('Groeperen op').selectOptions('status');
    const group = dropdown('Groeperen op').element().getBoundingClientRect();
    const sort = dropdown('Sorteren op').element().getBoundingClientRect();
    const sortLabel = page.getByText('Sorteren op', { exact: true }).element();
    expect.soft(sortLabel.getBoundingClientRect().top - group.bottom).toBeGreaterThanOrEqual(20);
    expect.soft(group.width).toBeCloseTo(sort.width);
    for (const [left, label] of [[group, 'Volgorde groepen'], [sort, 'Volgorde rijen']] as const) {
        const right = order(label).element().getBoundingClientRect();
        expect.soft(right.top).toBeCloseTo(left.top);
        expect.soft(right.left).toBeGreaterThan(left.right);
    }
    for (const label of ['Groeperen op', 'Volgorde groepen', 'Sorteren op', 'Volgorde rijen']) {
        const select = label.startsWith('Volgorde') ? order(label) : dropdown(label);
        const title = page.getByText(label, { exact: true }).element() as HTMLLabelElement;
        expect(title.control).toBe(select.element());
        expect.soft(select.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(165);
    }
});

test('keeps the field list reachable below long sort options in a short desktop window', async () => {
    const column = new Column<string, string>({ name: 'Oorspronkelijke betaalmethode', getValue: row => row });
    await showMenu(false, [column], true);
    await page.viewport(1024, 320);
    const sort = dropdown('Sorteren op');
    await sort.selectOptions(column.id);
    const select = sort.element() as HTMLSelectElement;
    expect(select.selectedOptions[0].text).toBe(column.name);
    const style = getComputedStyle(select);
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = style.font;
    const available = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    expect(context.measureText(column.name).width).toBeLessThanOrEqual(available);
    const list = page.getByRole('listbox').element();
    expect(list.parentElement!.clientHeight).toBeGreaterThan(40);
    await field('Status').click();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
});

test('keeps grouping independent of visible fields and row order, only in list mode', async () => {
    const { trigger, onSort } = await showMenu(false, [], true);
    const group = dropdown('Groeperen op');
    const direction = order('Volgorde groepen');
    await expect.element(group).toHaveValue('');
    expect(direction.query()).toBeNull();
    await field('Status').click();
    await expect.element(group.getByRole('option', { name: 'Bestelstatus' })).toBeInTheDocument();
    await group.selectOptions('status');
    await expect.element(direction).toHaveTextContent('Oplopend');
    await chooseOrder('Volgorde groepen', 'Aflopend');
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
    await expect.element(order('Volgorde rijen')).toHaveTextContent('A tot Z');
    expect(onSort).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveAttribute('aria-description', 'Groepering actief');
    await trigger.click();
    await expect.element(direction).toHaveTextContent('Aflopend');
    await page.getByRole('radio', { name: 'Kolommen' }).click();
    await expect.element(group).toBeDisabled();
    await expect.element(group).toHaveValue('');
    expect(direction.query()).toBeNull();
    await page.getByRole('radio', { name: 'Lijst' }).click();
    await expect.element(group).toHaveValue('status');
    await expect.element(direction).toHaveTextContent('Aflopend');
    await group.selectOptions('');
    await expect.element(direction).not.toBeInTheDocument();
    await expect.element(field('Status')).toHaveAttribute('aria-checked', 'false');
    await userEvent.keyboard('{Escape}');
    expect(trigger.element().hasAttribute('aria-description')).toBe(false);
});
