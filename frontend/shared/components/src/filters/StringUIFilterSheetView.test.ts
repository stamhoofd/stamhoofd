import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { reactive } from 'vue';
import { openFilterSheet } from '../../tests/helpers/openFilterSheet';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { StringFilterBuilder } from './StringUIFilter';

const name = new StringFilterBuilder({ key: 'name', name: 'Naam', icon: 'text-style' });
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [name] });

function readFilter(filter: StamhoofdFilter | null) {
    return reactive<object>(filter ? root.fromFilter(filter)! : root.create()) as GroupUIFilter;
}

const field = () => page.getByRole('textbox', { name: 'Naam' });
const checkedOperator = () => document.querySelector('.st-menu-item[aria-checked=true] .label')?.textContent?.trim();
const selectedOperator = () => document.querySelector('.st-menu-item[aria-selected=true] .label')?.textContent?.trim() ?? null;
const sheetIsOpen = () => !!document.querySelector('.st-menu');

async function chooseName() {
    await page.getByRole('option', { name: 'Naam', exact: true }).click();
    await expect.element(field(), { timeout: 5000 }).toBeVisible();
    await field().click();
}

describe('StringUIFilterSheetView', () => {
    test('checks “Bevat” by default and adds the filter with Toepassen', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await chooseName();

        expect([...document.querySelectorAll('.st-menu-item .label')].map(label => label.textContent!.trim())).toEqual([
            'Bevat', 'Bevat niet', 'Is gelijk aan', 'Is niet gelijk aan', 'Is leeg', 'Is niet leeg',
        ]);
        expect(checkedOperator()).toBe('Bevat');

        await userEvent.keyboard('Peeters');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ name: { $contains: 'Peeters' } });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('hides the field for “Is leeg” and applies with Enter on the checked operator', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await chooseName();

        await page.getByRole('option', { name: 'Is leeg' }).click();
        await expect.element(field()).not.toBeInTheDocument();
        expect(checkedOperator()).toBe('Is leeg');

        // The focus moved to the list, so the keys keep working: up to “Bevat”, then down to “Is leeg”
        await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}');
        expect(selectedOperator()).toBe('Bevat');
        await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
        expect(selectedOperator()).toBe('Is leeg');
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.build()).toEqual({ $or: [{ name: { $eq: '' } }, { name: { $eq: null } }] });
        await expect.poll(sheetIsOpen).toBe(false);
    });

    test('edits the filter that is already in the table, and removes it when the text is cleared', async () => {
        const filter = readFilter({ name: { $eq: 'Peeters' } });
        await openFilterSheet(filter);
        await chooseName();

        await expect.element(field()).toHaveValue('Peeters');
        expect(checkedOperator()).toBe('Is gelijk aan');
        await page.getByRole('option', { name: 'Bevat', exact: true }).click();
        await field().fill('Pee');
        await userEvent.keyboard('{Enter}');
        await expect.poll(() => filter.build()).toEqual({ name: { $contains: 'Pee' } });

        await page.getByRole('button', { name: 'Open' }).click();
        await chooseName();
        await field().fill('');
        await userEvent.keyboard('{Enter}');
        await expect.poll(() => filter.filters.length).toBe(0);
    });

    test('marks the empty field of a new filter and keeps the sheet open', async () => {
        const filter = readFilter(null);
        await openFilterSheet(filter);
        await chooseName();

        await userEvent.keyboard('{Enter}');

        await expect.element(field()).toHaveAttribute('aria-invalid', 'true');
        expect(sheetIsOpen()).toBe(true);
        expect(filter.filters).toHaveLength(0);
    });
});
