import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { reactive } from 'vue';
import { openInBottomSheet } from '../../tests/helpers/openInBottomSheet';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { createPhoneFilterSheet } from './phoneFilterSheet';
import { StringFilterBuilder } from './StringUIFilter';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const city = new StringFilterBuilder({ key: 'city', name: 'Gemeente', icon: 'location' });
const email = new StringFilterBuilder({ key: 'email', name: 'E-mailadres', icon: 'email' });
// A named group without a relation, like a questionnaire: it slides to a list of its own filters
const contact = new GroupUIFilterBuilder({ name: 'Contactgegevens', icon: 'user', builders: [email] });
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups, city, contact] });

function readFilter(filter: StamhoofdFilter | null) {
    return reactive<object>(filter ? root.fromFilter(filter)! : root.create()) as GroupUIFilter;
}

const sheet = () => page.getByRole('dialog');
const filterList = () => page.getByRole('combobox', { name: 'Filter op…' });
const activeFilters = () => page.getByRole('group', { name: 'Filters' });
const pills = () => page.getByTestId('filter-pill');

async function open(filter: GroupUIFilter) {
    await openInBottomSheet(() => createPhoneFilterSheet(filter));
}

async function addAgeGroup(name: string) {
    await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
    await page.getByRole('option', { name }).click();
    await page.getByRole('button', { name: 'Toepassen' }).click();
}

describe('createPhoneFilterSheet', () => {
    test('without active filters, opens the list of filters, and Toepassen shows the active filters with the new pill', async () => {
        const filter = readFilter(null);
        await open(filter);

        await expect.element(filterList(), { timeout: 10_000 }).toBeVisible();
        expect(activeFilters().query()).toBeNull();
        // The first view of the sheet has nothing to go back to
        expect(page.getByRole('button', { name: 'Terug' }).query()).toBeNull();

        await addAgeGroup('Kapoenen');

        await expect.element(activeFilters(), { timeout: 10_000 }).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['kapoenen'] } });
        await expect.element(pills().nth(0)).toHaveTextContent(/Leeftijdsgroep\s*is\s*Kapoenen/);
        // The active filters replaced the list and the editor: there is nothing to go back to
        expect(page.getByRole('button', { name: 'Terug' }).query()).toBeNull();

        // + Filter slides to the list again, and back returns to the active filters
        await page.getByRole('button', { name: 'Filter', exact: true }).click();
        await expect.element(filterList(), { timeout: 10_000 }).toBeVisible();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(activeFilters()).toBeVisible();
    });

    test('without active filters, Escape on the list without choosing closes the sheet', async () => {
        const filter = readFilter(null);
        await open(filter);
        await expect.element(filterList(), { timeout: 10_000 }).toBeVisible();

        // Into a filter and back, then back from the list
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(filterList()).toBeVisible();
        await userEvent.keyboard('{Escape}');

        await expect.poll(() => sheet().query()).toBeNull();
        expect(filter.filters).toHaveLength(0);
    });

    test('a filter in a named group, such as a questionnaire, also comes back to the active filters after Toepassen', async () => {
        const filter = readFilter(null);
        await open(filter);
        await expect.element(filterList(), { timeout: 10_000 }).toBeVisible();

        await page.getByRole('option', { name: 'Contactgegevens' }).click();
        await page.getByRole('listbox', { name: 'Contactgegevens' }).getByRole('option', { name: 'E-mailadres' }).click();
        await page.getByTestId('menu-field').fill('peeters');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.element(activeFilters(), { timeout: 10_000 }).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ email: { $contains: 'peeters' } });
        await expect.poll(() => pills().elements()).toHaveLength(1);
    });

    test('with active filters, opens the active filters, and stays there after Wissen', async () => {
        const filter = readFilter({ city: { $contains: 'Gent' } });
        await open(filter);

        await expect.element(activeFilters(), { timeout: 10_000 }).toBeVisible();
        await expect.poll(() => pills().elements()).toHaveLength(1);

        await page.getByRole('button', { name: 'Wissen' }).click();

        await expect.poll(() => filter.filters).toHaveLength(0);
        await expect.element(activeFilters()).toBeVisible();
        await expect.element(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
    });
});
