import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { reactive } from 'vue';
import { openFilterSheet } from '../../tests/helpers/openFilterSheet';
import { DateFilterBuilder } from './DateUIFilter';
import { UIDateFilterMode } from './DateUIFilterTypes';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';

const birthDay = new DateFilterBuilder({ key: 'birthDay', name: 'Geboortedatum', icon: 'calendar' });
const invoicedAt = new DateFilterBuilder({ key: 'invoicedAt', name: 'Factuurdatum', icon: 'calendar', nullable: true });
const createdAt = new DateFilterBuilder({ key: 'createdAt', name: 'Aangemaakt op', icon: 'calendar', defaultMode: UIDateFilterMode.LessThan });
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [birthDay, createdAt, invoicedAt] });

// End and start of 14 March 2016 in Belgian time
const endOf14March = new Date('2016-03-14T22:59:59.999Z');
const startOf14March = new Date('2016-03-13T23:00:00.000Z');

function readFilter(filter: StamhoofdFilter | null) {
    return reactive<object>(filter ? root.fromFilter(filter)! : root.create()) as GroupUIFilter;
}

const day = () => page.getByRole('textbox', { name: 'Dag', exact: true });
const year = () => page.getByRole('textbox', { name: 'Jaar', exact: true });
const calendar = () => document.querySelector('.date-selection-view');

async function choose(name: string) {
    await page.getByRole('option', { name, exact: true }).click();
    // The view loads asynchronously and focuses the day of its field. The test renderer can move that focus away, so focus it again.
    await expect.poll(() => document.querySelector<HTMLInputElement>('.st-menu-field input'), { timeout: 15000 }).not.toBeNull();
    document.querySelector<HTMLInputElement>('.st-menu-field input')!.focus();
    await expect.poll(() => document.activeElement).toBe(day().element());
}

function operators() {
    return [...document.querySelectorAll('.st-menu-item')].map(item => ({
        label: item.querySelector('.label')!.textContent!.trim(),
        checked: item.getAttribute('aria-checked') === 'true',
    }));
}

const selectedOperator = () => document.querySelector('.st-menu-item[aria-selected=true] .label')?.textContent?.trim() ?? null;
const sheetIsOpen = () => !!document.querySelector('.st-menu');

describe('DateUIFilterSheetView', () => {
    test('shows the empty field above the operators, without a calendar, with the default operator checked', async () => {
        await openFilterSheet(readFilter(null));
        await choose('Geboortedatum');

        await expect.element(page.getByRole('group', { name: 'Geboortedatum' })).toBeVisible();
        await expect.element(day()).toHaveValue('');
        expect(operators()).toEqual([
            { label: 'Gelijk aan', checked: false },
            { label: 'Niet gelijk aan', checked: false },
            { label: 'Later dan', checked: true },
            { label: 'Vroeger dan', checked: false },
        ]);
        expect(calendar()).toBeNull();
    });

    test('applies with Enter after typing a date and closes the sheet', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await userEvent.keyboard('14032016');
        expect(document.activeElement).toBe(year().element());
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.build()).toEqual({ birthDay: { $gt: endOf14March } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('applies with Toepassen and uses the default operator of the builder', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Aangemaakt op');
        expect(operators().find(operator => operator.checked)?.label).toBe('Vroeger dan');

        await userEvent.keyboard('14032016');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ createdAt: { $lt: startOf14March } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('moves through the operators with the arrow keys, checks one with Enter and applies with Enter in the field', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Geboortedatum');
        await userEvent.keyboard('14032016');

        await userEvent.keyboard('{ArrowDown}');
        expect(selectedOperator()).toBe('Gelijk aan');
        await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
        expect(selectedOperator()).toBe('Vroeger dan');

        await userEvent.keyboard('{Enter}');
        expect(operators().find(operator => operator.checked)?.label).toBe('Vroeger dan');
        expect(sheetIsOpen()).toBe(true);

        // Back to the field with arrow up from the first operator
        await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}');
        expect(selectedOperator()).toBeNull();
        expect(document.activeElement).toBe(day().element());
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.build()).toEqual({ birthDay: { $lt: startOf14March } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('marks an empty field and keeps the sheet open', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await userEvent.keyboard('{Enter}');

        await expect.element(day()).toHaveAttribute('aria-invalid', 'true');
        expect(sheetIsOpen()).toBe(true);
        expect(filter.filters).toHaveLength(0);

        await userEvent.keyboard('14032016');
        await expect.element(day()).not.toHaveAttribute('aria-invalid');
    });

    test('opens the calendar with a click and applies the picked day with Enter', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Geboortedatum');
        await userEvent.keyboard('01032016');

        await day().click();
        await expect.poll(calendar).not.toBeNull();
        await page.getByRole('complementary').getByRole('button', { name: '14', exact: true }).click();

        await expect.poll(calendar).toBeNull();
        expect(sheetIsOpen()).toBe(true);
        await expect.poll(() => document.activeElement).toBe(day().element());
        await expect.element(day()).toHaveValue('14');
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.build()).toEqual({ birthDay: { $gt: endOf14March } });
    });

    test('closes the open calendar when a typed date is applied with Enter', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await day().click();
        await expect.poll(calendar).not.toBeNull();
        await userEvent.keyboard('14032016{Enter}');

        await expect.poll(() => filter.build()).toEqual({ birthDay: { $gt: endOf14March } });
        await expect.poll(sheetIsOpen).toBe(false);
        await expect.poll(calendar).toBeNull();
    });

    test('closes the open calendar with Escape first, goes back to the filters with the next Escape, and closes the sheet with a third', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await day().click();
        await expect.poll(calendar).not.toBeNull();
        await userEvent.keyboard('14032016{Escape}');

        await expect.poll(calendar).toBeNull();
        expect(page.getByRole('heading', { name: 'Geboortedatum' }).query()).not.toBeNull();

        await userEvent.keyboard('{Escape}');
        await expect.poll(() => page.getByRole('heading', { name: 'Geboortedatum' }).query()).toBeNull();
        expect(sheetIsOpen()).toBe(true);
        await expect.element(page.getByRole('option', { name: 'Geboortedatum', exact: true })).toHaveAttribute('aria-selected', 'true');

        await userEvent.keyboard('{Escape}');
        await expect.poll(sheetIsOpen).toBe(false);
        expect(calendar()).toBeNull();
        expect(filter.filters).toHaveLength(0);
    });

    test('goes back to the filters with Backspace in an empty date, and only erases while the date has text', async () => {
        await openFilterSheet(readFilter(null));
        await choose('Geboortedatum');

        await userEvent.keyboard('1{Backspace}');
        await expect.element(day()).toHaveValue('');
        expect(page.getByRole('heading', { name: 'Geboortedatum' }).query()).not.toBeNull();

        await userEvent.keyboard('{Backspace}');
        await expect.poll(() => page.getByRole('heading', { name: 'Geboortedatum' }).query()).toBeNull();
        expect(sheetIsOpen()).toBe(true);
    });

    test('edits the filter that is already in the table', async () => {
        const filter = readFilter({ birthDay: { $lt: startOf14March } });
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await expect.element(day()).toHaveValue('14');
        expect(operators().find(operator => operator.checked)?.label).toBe('Vroeger dan');

        await userEvent.keyboard('{ArrowDown}{Enter}{ArrowUp}{Enter}');

        await expect.poll(() => filter.build()).toEqual({
            $and: [
                { birthDay: { $gte: startOf14March } },
                { birthDay: { $lte: endOf14March } },
            ],
        });
        expect(filter.filters).toHaveLength(1);
    });

    test('removes the filter from the table when its date is erased with Backspace', async () => {
        const filter = readFilter({ birthDay: { $gt: endOf14March } });
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        // To the year, then erase the year, month and day
        await userEvent.keyboard('{ArrowRight}{ArrowRight}{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}');
        await expect.element(day()).toHaveValue('');
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.filters.length).toBe(0);
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('keeps the sheet open on Enter with an incomplete date', async () => {
        const filter = readFilter({ birthDay: { $gt: endOf14March } });
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await userEvent.keyboard('{Backspace}{Enter}');

        expect(sheetIsOpen()).toBe(true);
        expect(filter.build()).toEqual({ birthDay: { $gt: endOf14March } });
    });

    test('opens a filter on an empty date with “Is leeg” checked and without a field', async () => {
        const filter = readFilter({ invoicedAt: { $eq: null } });
        await openFilterSheet(filter);
        await page.getByRole('option', { name: 'Factuurdatum', exact: true }).click();

        await expect.poll(() => operators(), { timeout: 15000 }).toEqual([
            { label: 'Gelijk aan', checked: false },
            { label: 'Niet gelijk aan', checked: false },
            { label: 'Later dan', checked: false },
            { label: 'Vroeger dan', checked: false },
            { label: 'Is leeg', checked: true },
            { label: 'Is niet leeg', checked: false },
        ]);
        expect(document.querySelector('.st-menu-field')).toBeNull();
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(sheetIsOpen).toBe(false);
        expect(filter.build()).toEqual({ invoicedAt: { $eq: null } });
    });

    test('adds a filter on a date that is not empty with “Is niet leeg”', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Factuurdatum');

        await page.getByRole('option', { name: 'Is niet leeg', exact: true }).click();
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ $not: { invoicedAt: { $eq: null } } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('still needs a date for the other operators of a nullable date', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Factuurdatum');

        await page.getByRole('button', { name: 'Toepassen' }).click();

        expect(sheetIsOpen()).toBe(true);
        expect(filter.filters).toHaveLength(0);
    });

    test('keeps the “niet” of an inverted date filter', async () => {
        const filter = readFilter(null);
        const inverted = birthDay.create({ isInverted: true });
        inverted.value = endOf14March;
        filter.filters.push(inverted);
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await page.getByRole('option', { name: 'Vroeger dan', exact: true }).click();
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ $not: { birthDay: { $lt: startOf14March } } });
    });

    test('removes the filter from the table when its date is cleared', async () => {
        const filter = readFilter({ birthDay: { $gt: endOf14March } });
        await openFilterSheet(filter);
        await choose('Geboortedatum');

        await day().click();
        await page.getByRole('complementary').getByRole('button', { name: 'Leegmaken' }).click();
        await expect.poll(calendar).toBeNull();
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.filters.length).toBe(0);
        await expect.poll(sheetIsOpen).toBe(false);
    });
});
