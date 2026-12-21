import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { reactive } from 'vue';
import { openFilterSheet } from '../../tests/helpers/openFilterSheet';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { NumberFilterFormat } from './NumberFilterFormat';
import { NumberFilterBuilder } from './NumberUIFilter';
import { SimpleNumberFilterBuilder } from './SimpleNumberUIFilter';
import { UINumberFilterMode } from './UINumberFilterMode';

const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history', defaultMode: UINumberFilterMode.GreaterThanOrEqual });
const balance = new NumberFilterBuilder({ key: 'balance', name: 'Openstaand bedrag', icon: 'card', type: NumberFilterFormat.Currency });
const startTime = new NumberFilterBuilder({ key: 'startTime', name: 'Startuur', icon: 'clock', type: NumberFilterFormat.TimeMinutes });
const groupAge = new SimpleNumberFilterBuilder({ name: 'Leeftijd van de groep', operator: 'past bij', icon: 'history', wrapper: { minAge: { $lte: FilterWrapperMarker } } });
const registration = new GroupUIFilterBuilder({
    name: 'huidige inschrijving',
    icon: 'links',
    builders: [new NumberFilterBuilder({ key: 'price', name: 'Prijs', icon: 'card' })],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [age, balance, startTime, groupAge, registration] });

function readFilter(filter: StamhoofdFilter | null) {
    return reactive<object>(filter ? root.fromFilter(filter)! : root.create()) as GroupUIFilter;
}

const field = (name: string) => page.getByRole('textbox', { name });

async function choose(name: string) {
    await page.getByRole('option', { name, exact: true }).click();
    // The view loads asynchronously and focuses its field
    await expect.element(field(name), { timeout: 5000 }).toBeVisible();
    await field(name).click();
}

function operators() {
    return [...document.querySelectorAll('.st-menu-item')].map(item => ({
        label: item.querySelector('.label')!.textContent!.trim(),
        checked: item.getAttribute('aria-checked') === 'true',
    }));
}

const selectedOperator = () => document.querySelector('.st-menu-item[aria-selected=true] .label')?.textContent?.trim() ?? null;
const sheetIsOpen = () => !!document.querySelector('.st-menu');

describe('NumberUIFilterSheetView', () => {
    test('shows the field above the operators, with the default operator of the filter checked', async () => {
        await openFilterSheet(readFilter(null));
        await page.getByRole('option', { name: 'Leeftijd', exact: true }).click();

        await expect.element(field('Leeftijd'), { timeout: 5000 }).toHaveValue('');
        await expect.poll(() => document.activeElement).toBe(field('Leeftijd').element());
        expect(operators()).toEqual([
            { label: 'Gelijk aan (=)', checked: false },
            { label: 'Niet gelijk aan (≠)', checked: false },
            { label: 'Groter dan (>)', checked: false },
            { label: 'Groter dan of gelijk aan (≥)', checked: true },
            { label: 'Kleiner dan (<)', checked: false },
            { label: 'Kleiner dan of gelijk aan (≤)', checked: false },
        ]);
    });

    test('adds the filter with Toepassen and closes the sheet', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd');

        await userEvent.keyboard('7');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ age: { $gte: 7 } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('applies with Enter in the field', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd');

        await userEvent.keyboard('12{Enter}');

        await expect.poll(() => filter.build()).toEqual({ age: { $gte: 12 } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('adds the filter once when Toepassen is clicked twice', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd');

        await userEvent.keyboard('7');
        await page.getByRole('button', { name: 'Toepassen' }).dblClick();

        await expect.poll(sheetIsOpen).toBe(false);
        expect(filter.filters).toHaveLength(1);
    });

    test('moves through the operators with the arrow keys, checks one with Enter and applies with Enter on the checked operator', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd');
        await userEvent.keyboard('7');

        await userEvent.keyboard('{ArrowDown}');
        expect(selectedOperator()).toBe('Gelijk aan (=)');
        await userEvent.keyboard('{ArrowDown}{ArrowDown}');
        expect(selectedOperator()).toBe('Groter dan (>)');

        await userEvent.keyboard('{Enter}');
        expect(operators().find(operator => operator.checked)?.label).toBe('Groter dan (>)');
        expect(sheetIsOpen()).toBe(true);

        // Back to the field with arrow up from the first operator
        await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
        expect(document.activeElement).toBe(field('Leeftijd').element());
        expect(selectedOperator()).toBeNull();
        await userEvent.keyboard('{Backspace}8');

        await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
        await expect.poll(() => filter.build()).toEqual({ age: { $gt: 8 } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('edits the filter that is already in the table', async () => {
        const filter = readFilter({ age: { $lt: 7 } });
        await openFilterSheet(filter);
        await choose('Leeftijd');

        await expect.element(field('Leeftijd')).toHaveValue('7');
        expect(operators().find(operator => operator.checked)?.label).toBe('Kleiner dan (<)');

        await field('Leeftijd').fill('9');
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.build()).toEqual({ age: { $lt: 9 } });
        expect(filter.filters).toHaveLength(1);
    });

    test('marks a text that is not a number and keeps the sheet open', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd');

        await userEvent.keyboard('abc{Enter}');

        await expect.element(field('Leeftijd')).toHaveAttribute('aria-invalid', 'true');
        expect(sheetIsOpen()).toBe(true);
        expect(filter.filters).toHaveLength(0);

        await field('Leeftijd').fill('3');
        await expect.element(field('Leeftijd')).not.toHaveAttribute('aria-invalid');
    });

    test('removes the filter from the table when its field is cleared', async () => {
        const filter = readFilter({ age: { $gte: 7 } });
        await openFilterSheet(filter);
        await choose('Leeftijd');

        await field('Leeftijd').fill('');
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.filters.length).toBe(0);
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('reads an amount like the price input and a time of day', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Openstaand bedrag');
        expect(operators().find(operator => operator.checked)?.label).toBe('Groter dan (>)');
        await userEvent.keyboard('5,5{Enter}');
        await expect.poll(() => filter.build()).toEqual({ balance: { $gt: 5_5000 } });

        await page.getByRole('button', { name: 'Open' }).click();
        await choose('Startuur');
        await userEvent.keyboard('9:30{Enter}');
        await expect.poll(() => filter.build()).toEqual({ $and: [{ balance: { $gt: 5_5000 } }, { startTime: { $eq: 9 * 60 + 30 } }] });
    });

    test('shows an amount filter as a price field with euro like other price fields, and the pill as a price', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Openstaand bedrag');

        await userEvent.keyboard('15');
        expect(document.querySelector('.st-menu-field .float-input')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('15 euro');
        await expect.element(field('Openstaand bedrag')).toHaveAttribute('inputmode', 'decimal');
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.build()).toEqual({ balance: { $gt: 15_0000 } });
        const pillValue = filter.filters[0].styledDescription.at(-1)!.text;
        expect(pillValue).toBe(Formatter.price(15_0000));
        expect(pillValue).toContain('€');
    });

    describe('keeps the filter of an amount that is not a number in the table', () => {
        const ways: { name: string; apply: () => Promise<void> }[] = [
            { name: 'Enter in the field', apply: () => userEvent.keyboard('{Enter}') },
            { name: 'a click on Toepassen', apply: () => page.getByRole('button', { name: 'Toepassen' }).click() },
            // Arrow down three times reaches the checked default operator, Groter dan
            { name: 'Enter on the checked operator', apply: () => userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}') },
        ];

        for (const { name, apply } of ways) {
            test(`applied with ${name}`, async () => {
                const filter = readFilter({ balance: { $gt: 5_0000 } });
                await openFilterSheet(filter);
                await choose('Openstaand bedrag');

                await field('Openstaand bedrag').fill('abc');
                await apply();

                await expect.element(field('Openstaand bedrag')).toHaveAttribute('aria-invalid', 'true');
                await expect.element(field('Openstaand bedrag')).toHaveValue('abc');
                expect(sheetIsOpen()).toBe(true);
                expect(filter.build()).toEqual({ balance: { $gt: 5_0000 } });

                // Typing again removes the error, also when the number does not change
                await field('Openstaand bedrag').click();
                await userEvent.keyboard('{Backspace}');
                await expect.element(field('Openstaand bedrag')).not.toHaveAttribute('aria-invalid');
            });
        }
    });

    test('shows the one operator of a filter on one value checked below the field, and applies it', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd van de groep');

        expect(operators()).toEqual([{ label: 'Past bij', checked: true }]);
        await userEvent.keyboard('7{Enter}');

        await expect.poll(() => filter.build()).toEqual({ minAge: { $lte: 7 } });
    });

    test('applies a filter on one value with a click on its checked operator', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd van de groep');

        await userEvent.keyboard('12');
        await page.getByRole('option', { name: 'Past bij' }).click();

        await expect.poll(() => filter.build()).toEqual({ minAge: { $lte: 12 } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('adds a number filter found inside a relation wrapped in that relation', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);

        await userEvent.keyboard('prijs');
        await choose('Prijs');
        await userEvent.keyboard('25{Enter}');

        await expect.poll(() => filter.build()).toEqual({ registrations: { $elemMatch: { price: { $eq: 25 } } } });
    });

    test('goes back to the list with the back arrow without adding the filter', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await choose('Leeftijd');
        await userEvent.keyboard('7');

        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(page.getByRole('combobox', { name: 'Filter op…' })).toBeVisible();
        expect(filter.filters).toHaveLength(0);
    });
});
