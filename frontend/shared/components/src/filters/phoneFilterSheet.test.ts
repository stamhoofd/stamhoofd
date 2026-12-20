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
const defaultAgeGroup = new MultipleChoiceFilterBuilder({
    name: 'Standaard leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { defaultAgeGroupId: { $in: FilterWrapperMarker } },
});
const registration = new GroupUIFilterBuilder({
    name: 'huidige inschrijving',
    icon: 'links',
    builders: [defaultAgeGroup],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups, city, contact, registration] });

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
    await page.getByRole('button', { name: 'Terug' }).click();
}

describe('createPhoneFilterSheet', () => {
    test('without active filters, opens the list of filters, and adding a filter shows the active filters with the new pill', async () => {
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

    test('without active filters, a tick applies right away, and back shows the active filters with the new pill', async () => {
        const filter = readFilter(null);
        await open(filter);
        await expect.element(filterList(), { timeout: 10_000 }).toBeVisible();

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['welpen'] } });
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();

        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(activeFilters(), { timeout: 10_000 }).toBeVisible();
        await expect.element(pills().nth(0)).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
        expect(page.getByRole('button', { name: 'Terug' }).query()).toBeNull();
    });

    test('a tick inside a relation applies right away, and back shows the active filters with the relation pill', async () => {
        const filter = readFilter(null);
        await open(filter);
        await expect.element(filterList(), { timeout: 10_000 }).toBeVisible();

        await page.getByRole('option', { name: 'Huidige inschrijving' }).click();
        await page.getByRole('option', { name: 'Standaard leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['welpen'] } } } });
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();

        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(activeFilters(), { timeout: 10_000 }).toBeVisible();
        await expect.element(pills().nth(0)).toHaveTextContent(/huidige inschrijving/i);
        expect(filter.build()).toEqual({ registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['welpen'] } } } });
    });

    test('back without a change stays on the list of filters, also after an empty filter group or a tick that was undone', async () => {
        const filter = readFilter(null);
        await open(filter);
        await expect.element(filterList(), { timeout: 10_000 }).toBeVisible();

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        await expect.element(page.getByRole('group', { name: 'Filtergroep' }), { timeout: 5000 }).toBeVisible();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(filterList()).toBeVisible();

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(filterList()).toBeVisible();

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(filterList()).toBeVisible();
        expect(activeFilters().query()).toBeNull();
        expect(filter.filters).toHaveLength(0);
    });

    test('tapping next to the sheet keeps what is ticked, also when editing a pill', async () => {
        const filter = readFilter({ groupId: { $in: ['kapoenen'] } });
        await open(filter);
        await expect.element(activeFilters(), { timeout: 10_000 }).toBeVisible();

        await page.getByRole('button', { name: 'Kapoenen', exact: true }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['kapoenen', 'welpen'] } });

        (page.getByTestId('bottom-sheet-backdrop').element() as HTMLElement).click();
        await expect.poll(() => sheet().query()).toBeNull();
        expect(filter.build()).toEqual({ groupId: { $in: ['kapoenen', 'welpen'] } });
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

    test('a filter in a named group, such as a questionnaire, also comes back to the active filters once added', async () => {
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
