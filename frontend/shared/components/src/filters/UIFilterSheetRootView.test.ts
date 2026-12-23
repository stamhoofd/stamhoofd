import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { File, FilterWrapperMarker, Group, GroupSettings, Image, isEqualFilter, LimitedFilteredRequest, TranslatedString } from '@stamhoofd/structures';
import bancontact from '@stamhoofd/assets/images/partners/icons/bancontact.svg?no-inline';
import { describe, expect, test } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import { defineComponent, h, reactive } from 'vue';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { closeAddFilterSheet, openFilterSheet, openInFilterSheet, renderInModalStack } from '../../tests/helpers/openFilterSheet';
import { usePositionableSheet } from '../tables/usePositionableSheet';
import { filterSheetWidth } from './components/useEditFilterInGroup';
import UIFilterSheetRootView from './UIFilterSheetRootView.vue';
import type { ObjectFetcher } from '../tables/classes/ObjectFetcher';
import { ColorHelper } from '../ColorHelper';
import { getGroupInitials } from '../thumbnails/thumbnailInitials';
import { GroupUIFilter, GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import type { RelationFetcherSubFilterOption } from './RelationFetcher';
import { RelationFetcher, RelationFetcherSubFilter } from './RelationFetcher';
import { RelationFilterBuilder } from './RelationUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
import type { UIFilterBuilder } from './UIFilter';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    keywords: ['tak'],
    options: ['Kapoenen', 'Welpen', 'Givers'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });
const name = new StringFilterBuilder({ key: 'name', name: 'Naam', icon: 'text-style' });
const email = new StringFilterBuilder({ key: 'email', name: 'E-mailadres', icon: 'email' });

const defaultAgeGroup = new MultipleChoiceFilterBuilder({
    name: 'Standaard leeftijdsgroep',
    icon: 'group',
    keywords: ['tak'],
    options: ['Kapoenen', 'Welpen'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { defaultAgeGroupId: { $in: FilterWrapperMarker } },
});
const registration = new GroupUIFilterBuilder({
    name: 'huidige inschrijving',
    icon: 'links',
    builders: [defaultAgeGroup],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});

const allergies = new StringFilterBuilder({ key: 'allergies', name: 'Allergieën', icon: 'text-style' });

const root = new GroupUIFilterBuilder({
    icon: 'category',
    builderGroups: [
        { builders: [ageGroups, age] },
        { title: 'Contactgegevens', builders: [name, email] },
        // Like the questionnaires of the orders table, a group before the advanced filters
        { title: 'Vragenlijsten', builders: [allergies] },
        { title: 'Geavanceerd', builders: [registration] },
    ],
});

function readFilter(filter: StamhoofdFilter | null) {
    return reactive<object>(filter ? root.fromFilter(filter)! : root.create()) as GroupUIFilter;
}

async function open(filter: GroupUIFilter) {
    await openFilterSheet(filter);
}

/** The filters that + Filter of a filter group opens in a second sheet on top of the group. */
const addFilterList = () => page.getByRole('listbox', { name: 'Filter', exact: true }).last();

function sections() {
    return [...document.querySelectorAll('.st-menu-section')].map(section => ({
        title: section.querySelector('.title')?.textContent?.trim(),
        items: [...section.querySelectorAll('.st-menu-item .label')].map(label => label.textContent!.trim()),
    }));
}

describe('UIFilterSheetRootView', () => {
    test('lists the groups of the builder in order, with the filter group at the end of the advanced filters', async () => {
        await open(readFilter(null));

        expect(sections()).toEqual([
            { title: undefined, items: ['Leeftijdsgroep', 'Leeftijd'] },
            { title: 'Contactgegevens', items: ['Naam', 'E-mailadres'] },
            { title: 'Vragenlijsten', items: ['Allergieën'] },
            { title: 'Geavanceerd', items: ['Huidige inschrijving', 'Filtergroep (en/of)'] },
        ]);
        expect(document.querySelector('.st-menu-item .item-icon .st-icon.group')).not.toBeNull();
        expect(document.querySelectorAll('.st-menu-item .arrow')).toHaveLength(7);
    });

    test('adds the filter group to the advanced filters, not to a questionnaire with the same title before them', async () => {
        const builder = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                { title: 'Geavanceerd', builders: [allergies] },
                { title: 'Geavanceerd', builders: [registration] },
            ],
        });
        await open(reactive<object>(builder.create()) as GroupUIFilter);

        expect(sections()).toEqual([
            { title: 'Geavanceerd', items: ['Allergieën'] },
            { title: 'Geavanceerd', items: ['Huidige inschrijving', 'Filtergroep (en/of)'] },
        ]);
    });

    test('focuses the search field', async () => {
        await open(readFilter(null));

        await expect.poll(() => document.activeElement).toBe(document.querySelector('[data-testid="menu-search"] input, input[data-testid="menu-search"]'));
    });

    test('Escape closes the sheet and gives the focus back to the button that opened it', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('{Escape}');

        await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
        await expect.element(page.getByRole('button', { name: 'Open' })).toHaveFocus();
    });

    test('searches the filters and the filters inside a relation', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('leef');

        expect(sections()).toEqual([
            { title: undefined, items: ['Leeftijdsgroep', 'Leeftijd'] },
            { title: 'Huidige inschrijving', items: ['Standaard leeftijdsgroep'] },
        ]);
        expect([...document.querySelectorAll('.st-menu-item mark')].map(mark => mark.textContent)).toEqual(['Leef', 'Leef', 'leef']);
    });

    test('a short search only finds and marks names from the start of a word, a longer one also inside a word', async () => {
        await open(readFilter(null));
        const marks = () => [...document.querySelectorAll('.st-menu-item mark')].map(mark => mark.textContent);

        // “ge” is inside “Huidige inschrijving” and “Allergieën”, and no name has a word that starts with it
        await userEvent.keyboard('ge');
        expect(sections()).toEqual([]);

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('in');
        expect(sections()).toEqual([{ title: undefined, items: ['Huidige inschrijving'] }]);
        expect(marks()).toEqual(['in']);

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('email');
        expect(marks()).toEqual(['E-mail']);

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('dige');
        expect(sections()).toEqual([{ title: undefined, items: ['Huidige inschrijving'] }]);
        expect(marks()).toEqual(['dige']);
    });

    test('searches without hyphens, spaces and accents', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('e mail');
        expect(sections()).toEqual([{ title: undefined, items: ['E-mailadres'] }]);

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('allergieen');
        expect(sections()).toEqual([{ title: undefined, items: ['Allergieën'] }]);
    });

    test('finds all filters of a group by its title', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('contactgeg');

        expect(sections()).toEqual([{ title: undefined, items: ['Naam', 'E-mailadres'] }]);
    });

    test('finds a group by its title only from the start of a word', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('gegevens');

        expect(sections()).toEqual([]);
    });

    test('finds a filter by its keywords, also inside a relation', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('tak');

        expect(sections()).toEqual([
            { title: undefined, items: ['Leeftijdsgroep'] },
            { title: 'Huidige inschrijving', items: ['Standaard leeftijdsgroep'] },
        ]);
    });

    test('shows all filters without highlighting for a search of only a hyphen', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('-');

        expect(sections().flatMap(section => section.items)).toHaveLength(7);
        expect(document.querySelectorAll('.st-menu-item mark')).toHaveLength(0);
    });

    test('shows that nothing matches the search', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('lidnummer');

        expect(sections()).toEqual([]);
        await expect.element(page.getByText('Geen resultaten')).toBeVisible();
    });

    test('slides to the values of a choice filter and edits the table live while ticking, without Toepassen', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        // The view loads asynchronously
        await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();
        expect(filter.filters).toHaveLength(0);
        expect(document.querySelector('.st-menu-item .checkbox')).not.toBeNull();

        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['kapoenen'] } });
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['kapoenen', 'welpen'] } });
        expect(filter.filters).toHaveLength(1);
        await expect.element(page.getByRole('option', { name: 'Welpen' })).toHaveAttribute('aria-checked', 'true');
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();

        // Unticking every value removes the filter, so the table shows all rows again
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.filters).toHaveLength(0);

        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
    });

    test('searches the values of a choice filter', async () => {
        await open(readFilter(null));

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('combobox', { name: 'Zoeken' }).fill('wel');

        expect([...document.querySelectorAll('.st-menu-item .label')].map(label => label.textContent)).toEqual(['Welpen']);
        expect([...document.querySelectorAll('.st-menu-item mark')].map(mark => mark.textContent)).toEqual(['Wel']);
    });

    test('shows the explanation of a filter below its name, also in search results and inside a relation', async () => {
        const lastAgeGroup = new MultipleChoiceFilterBuilder({
            name: 'Laatste leeftijdsgroep',
            description: 'De leeftijdsgroep van de laatste inschrijving',
            icon: 'group',
            options: ['Kapoenen', 'Welpen'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
            wrapper: { groupId: { $in: FilterWrapperMarker } },
        });
        const history = new GroupUIFilterBuilder({
            name: 'historische inschrijving',
            description: 'Een inschrijving in eender welk werkjaar',
            icon: 'links',
            builders: [lastAgeGroup],
            wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
        });
        await open(reactive<object>(new GroupUIFilterBuilder({ builders: [age, history] }).create()) as GroupUIFilter);

        const descriptions = () => [...document.querySelectorAll('.st-menu-item')].map(item => [
            item.querySelector('.label')!.textContent!.trim(),
            item.querySelector('.description')?.textContent?.trim() ?? null,
        ]);
        expect(descriptions()).toEqual([
            ['Leeftijd', null],
            ['Historische inschrijving', 'Een inschrijving in eender welk werkjaar'],
            ['Filtergroep (en/of)', null],
        ]);

        await userEvent.keyboard('leeftijdsgroep');
        await expect.poll(descriptions).toEqual([
            ['Laatste leeftijdsgroep', 'De leeftijdsgroep van de laatste inschrijving'],
        ]);
    });

    test('adds a filter found inside a relation wrapped in that relation', async () => {
        const filter = readFilter({ age: { $gte: 7 } });
        await open(filter);

        await userEvent.keyboard('standaard');
        await page.getByRole('option', { name: 'Standaard leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();

        await expect.poll(() => filter.build()).toEqual({
            $and: [
                { age: { $gte: 7 } },
                { registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['kapoenen', 'welpen'] } } } },
            ],
        });
        expect(filter.filters).toHaveLength(2);
    });

    test('finds the filters of a list inside a relation, such as a large questionnaire of the member, also by the name of the list, and adds them wrapped in that relation', async () => {
        const diet: UIFilterBuilder = new StringFilterBuilder({ key: 'diet', name: 'Medische fiche → Dieet', icon: 'text-style' });
        diet.namePrefix = 'Medische fiche';
        const member = new GroupUIFilterBuilder({
            name: 'Lid',
            icon: 'links',
            builders: [name, new GroupUIFilterBuilder({ name: 'Medische fiche', icon: 'file', builders: [diet] })],
            wrapper: { member: { $elemMatch: FilterWrapperMarker } },
        });
        const filter = reactive<object>(new GroupUIFilterBuilder({ icon: 'category', builders: [age, member] }).create()) as GroupUIFilter;
        await open(filter);

        const results = () => [...document.querySelectorAll('.st-menu-section')].map(section => ({
            title: section.querySelector('.title')?.textContent?.trim(),
            items: [...section.querySelectorAll('.st-menu-item')].map(item => [item.querySelector('.label')!.textContent.trim(), item.querySelector('.description')?.textContent.trim()]),
        }));

        await userEvent.keyboard('dieet');
        expect(results()).toEqual([{ title: 'Lid', items: [['Dieet', 'Medische fiche']] }]);

        // The name of the list finds its filters, not the list: that would add them without the relation
        await page.getByRole('combobox', { name: 'Filter op…' }).fill('medische');
        expect(results()).toEqual([{ title: 'Lid', items: [['Dieet', 'Medische fiche']] }]);

        await page.getByRole('option', { name: 'Dieet' }).click();
        await page.getByTestId('menu-field').fill('vegan');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ member: { $elemMatch: { diet: { $contains: 'vegan' } } } });
    });

    test('edits the filter of the table instead of adding a second one', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await expect.element(page.getByRole('option', { name: 'Welpen' }), { timeout: 5000 }).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('option', { name: 'Givers' }).click();

        await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen', 'givers'] } }, { age: { $gte: 7 } }] });
    });

    test('a filter of the table that is unticked and ticked again keeps its position', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ age: { $gte: 7 } });

        await page.getByRole('option', { name: 'Givers' }).click();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['givers'] } }, { age: { $gte: 7 } }] });
    });

    test('slides to the filters of a relation and adds the relation with its first condition', async () => {
        const filter = readFilter({ age: { $gte: 7 } });
        await open(filter);

        await page.getByRole('option', { name: 'Huidige inschrijving' }).click();
        await expect.element(page.getByRole('heading', { name: 'Huidige inschrijving' }), { timeout: 5000 }).toBeVisible();
        expect(sections()).toEqual([
            { title: undefined, items: ['Standaard leeftijdsgroep', 'Filtergroep (en/of)'] },
        ]);
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();

        await page.getByRole('option', { name: 'Standaard leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['kapoenen'] } } } }] });

        // Later changes edit the same relation
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['kapoenen', 'welpen'] } } } }] });
        expect(filter.filters).toHaveLength(2);

        // A relation that loses its last condition is removed
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ age: { $gte: 7 } });
    });

    test('after a tick in a new relation, Escape shows the conditions of the relation with the new one, and the next Escape goes back to the filters', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Huidige inschrijving' }).click();
        await page.getByRole('option', { name: 'Standaard leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await expect.poll(() => filter.build()).toEqual({ registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['kapoenen'] } } } });

        await userEvent.keyboard('{Escape}');
        const conditions = page.getByRole('group', { name: 'Huidige inschrijving' });
        await expect.element(conditions, { timeout: 5000 }).toBeVisible();
        await expect.element(conditions.getByTestId('condition-pill')).toHaveTextContent(/Standaard leeftijdsgroep\s*is\s*Kapoenen/);
        await expect.element(conditions.getByRole('button', { name: 'Filter', exact: true })).toHaveFocus();

        await userEvent.keyboard('{Escape}');
        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
        expect(filter.build()).toEqual({ registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['kapoenen'] } } } });
    });

    test('does not add a relation that gets no conditions', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Huidige inschrijving' }).click();
        await expect.element(page.getByRole('heading', { name: 'Huidige inschrijving' }), { timeout: 5000 }).toBeVisible();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
        expect(filter.filters).toHaveLength(0);
    });

    test('slides to the empty conditions of a new filter group (en/of), and adds three conditions with “of” without closing the sheet', async () => {
        const filter = readFilter({ name: { $contains: 'Peeters' } });
        await open(filter);

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        await expect.element(group, { timeout: 5000 }).toBeVisible();
        await expect.element(page.getByRole('heading', { name: 'Filtergroep' })).toBeVisible();
        expect(group.getByTestId('condition-pill').elements()).toHaveLength(0);
        const hint = group.getByText('Voeg voorwaarden toe die je met en/of combineert');
        await expect.element(hint).toBeVisible();
        // The add button has the focus, so Enter adds the first filter
        await expect.element(group.getByRole('button', { name: 'Filter', exact: true })).toHaveFocus();
        await userEvent.keyboard('{Enter}');

        // The filters of the group open on top of it, with a subgroup as the last of the advanced filters
        const filters = addFilterList();
        await expect.element(filters, { timeout: 5000 }).toBeVisible();
        expect(sections().find(section => section.title === 'Geavanceerd')?.items.at(-1)).toBe('Filtergroep (en/of)');
        await filters.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();
        await closeAddFilterSheet();

        // The group is in the table with its first condition
        await expect.element(group.getByTestId('condition-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Givers/);
        await expect.poll(() => filter.build()).toEqual({ $and: [{ name: { $contains: 'Peeters' } }, { groupId: { $in: ['givers'] } }] });
        // The en/of choice shows from the second condition
        expect(group.getByRole('combobox').elements()).toHaveLength(0);
        expect(hint.query()).toBeNull();

        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Leeftijd', exact: true }).click();
        await page.getByRole('textbox', { name: 'Leeftijd' }).fill('16');
        await userEvent.keyboard('{Enter}');
        await expect.element(group.getByTestId('condition-pill').nth(1)).toHaveTextContent(/Leeftijd\s*=\s*16/);
        await expect.element(group.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('or');

        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'E-mailadres' }).click();
        await page.getByTestId('menu-field').fill('peeters');
        await page.getByRole('button', { name: 'Toepassen' }).click();
        await expect.element(group.getByTestId('condition-pill').nth(2)).toHaveTextContent(/E-mailadres\s*bevat\s*peeters/);

        await expect.poll(() => filter.build()).toEqual({
            $and: [
                { name: { $contains: 'Peeters' } },
                { $or: [{ groupId: { $in: ['givers'] } }, { age: { $eq: 16 } }, { email: { $contains: 'peeters' } }] },
            ],
        });
        expect(filter.filters).toHaveLength(2);

        // Choosing “en” applies to the whole group, which stays a group once its view closes
        await group.getByRole('combobox', { name: 'Combineer de voorwaarden met' }).selectOptions('and');
        const andGroup = {
            $and: [
                { name: { $contains: 'Peeters' } },
                { $and: [{ groupId: { $in: ['givers'] } }, { age: { $eq: 16 } }, { email: { $contains: 'peeters' } }] },
            ],
        };
        await expect.poll(() => filter.build()).toEqual(andGroup);
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
        expect(filter.filters).toHaveLength(2);
        expect(filter.build()).toEqual(andGroup);
    });

    test('keeps a new filter group with “of” as a group when it is the only filter of the table, and adds the next filter next to it', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        const filters = addFilterList();
        for (const value of ['16', '17']) {
            await group.getByRole('button', { name: 'Filter', exact: true }).click();
            await filters.getByRole('option', { name: 'Leeftijd', exact: true }).click();
            await page.getByRole('textbox', { name: 'Leeftijd' }).fill(value);
            await userEvent.keyboard('{Enter}');
        }
        await expect.element(group.getByTestId('condition-pill').nth(1)).toHaveTextContent(/Leeftijd\s*=\s*17/);
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();

        expect(filter.mode).toBe(GroupUIFilterMode.And);
        expect(filter.filters).toHaveLength(1);
        expect(filter.filters[0]).toBeInstanceOf(GroupUIFilter);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();
        await expect.poll(() => filter.build()).toEqual({
            $and: [
                { $or: [{ age: { $eq: 16 } }, { age: { $eq: 17 } }] },
                { groupId: { $in: ['givers'] } },
            ],
        });
    });

    test('a choice in a new filter group applies on every tick, shows in the group right away, and Escape or back closes the filters with it', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        const filters = addFilterList();
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();
        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['givers'] } });
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();
        // The group below the filters shows it right away
        await expect.element(group.getByTestId('condition-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Givers/);

        // After a tick, Escape closes the filters at once, back to the group with its new condition and + Filter
        await userEvent.keyboard('{Escape}');
        await expect.poll(() => document.querySelectorAll('.positionable-sheet').length).toBe(1);
        await expect.element(group.getByTestId('condition-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Givers/);
        await expect.element(group.getByRole('button', { name: 'Filter', exact: true })).toHaveFocus();

        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        // The back arrow of the value list, not the one of the group below it, also closes the filters
        await page.getByRole('button', { name: 'Terug' }).last().click();
        await expect.poll(() => document.querySelectorAll('.positionable-sheet').length).toBe(1);

        await expect.element(group.getByTestId('condition-pill').nth(1)).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
        await expect.poll(() => filter.build()).toEqual({ $or: [{ groupId: { $in: ['givers'] } }, { groupId: { $in: ['welpen'] } }] });
    });

    test('adds the same filter again with another value to a filter group with “of”, instead of editing the first one', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        const filters = addFilterList();
        for (const value of ['Givers', 'Welpen']) {
            await group.getByRole('button', { name: 'Filter', exact: true }).click();
            await filters.getByRole('option', { name: 'Leeftijdsgroep' }).click();
            await expect.element(page.getByRole('option', { name: 'Givers' })).toHaveAttribute('aria-checked', 'false');
            await page.getByRole('option', { name: value }).click();
            await closeAddFilterSheet();
        }

        await expect.element(group.getByTestId('condition-pill').nth(1)).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
        await expect.poll(() => filter.build()).toEqual({ $or: [{ groupId: { $in: ['givers'] } }, { groupId: { $in: ['welpen'] } }] });
    });

    test('adds a question of a questionnaire to a filter group with “of” as one more condition', async () => {
        const questionnaire = new GroupUIFilterBuilder({ name: 'Vragenlijst', icon: 'list', builders: [allergies] });
        const filter = reactive<object>(new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups, age, questionnaire] }).create()) as GroupUIFilter;
        await open(filter);

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        const filters = addFilterList();
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Leeftijd', exact: true }).click();
        await page.getByRole('textbox', { name: 'Leeftijd' }).fill('16');
        await userEvent.keyboard('{Enter}');
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();
        await closeAddFilterSheet();
        await expect.element(group.getByTestId('condition-pill').nth(1)).toBeVisible();

        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await filters.getByRole('option', { name: 'Vragenlijst' }).click();
        await page.getByRole('listbox', { name: 'Vragenlijst' }).getByRole('option', { name: 'Allergieën' }).click();
        await page.getByTestId('menu-field').fill('noten');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.element(group.getByTestId('condition-pill').nth(2)).toHaveTextContent(/Allergieën\s*bevat\s*noten/);
        await expect.poll(() => filter.build()).toEqual({
            $or: [{ age: { $eq: 16 } }, { groupId: { $in: ['givers'] } }, { allergies: { $contains: 'noten' } }],
        });
    });

    test('removes a filter group from the table when its last condition is removed, and Escape goes back to the filters', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await addFilterList().getByRole('option', { name: 'Leeftijd', exact: true }).click();
        await page.getByRole('textbox', { name: 'Leeftijd' }).fill('16');
        await userEvent.keyboard('{Enter}');
        await expect.poll(() => filter.build()).toEqual({ age: { $eq: 16 } });

        await group.getByTestId('condition-pill').getByRole('button', { name: /verwijderen/ }).click();
        await expect.poll(() => filter.filters).toHaveLength(0);

        await userEvent.keyboard('{Escape}');
        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
        expect(filter.filters).toHaveLength(0);
    });

    test('slides to the filters of a named group, such as Naam, with its name as title', async () => {
        const nameGroup = new GroupUIFilterBuilder({ name: 'Naam', icon: 'user', builders: [name, email] });
        const filter = reactive<object>(new GroupUIFilterBuilder({ icon: 'category', builders: [age, nameGroup] }).create()) as GroupUIFilter;
        await open(filter);

        await page.getByRole('option', { name: 'Naam' }).click();
        await expect.element(page.getByRole('heading', { name: 'Naam' }), { timeout: 5000 }).toBeVisible();
        await page.getByRole('listbox', { name: 'Naam' }).getByRole('option', { name: 'E-mailadres' }).click();
        await page.getByTestId('menu-field').fill('peeters');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ email: { $contains: 'peeters' } });
    });

    test('does not add a filter group that gets no conditions', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        await expect.element(page.getByRole('group', { name: 'Filtergroep' }), { timeout: 5000 }).toBeVisible();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
        expect(filter.filters).toHaveLength(0);
    });

    test('adds a filter to a table filter that combines with “or” as an extra condition, instead of editing a filter in it', async () => {
        const filter = readFilter({ $or: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();

        await expect.poll(() => filter.build()).toEqual({
            $and: [
                { $or: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] },
                { groupId: { $in: ['givers', 'kapoenen'] } },
            ],
        });
    });

    test('selects and deselects all values, and hides that row while searching', async () => {
        const statuses = new MultipleChoiceFilterBuilder({
            name: 'Status',
            icon: 'flag',
            options: ['Actief', 'Gestopt'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
            wrapper: { status: { $in: FilterWrapperMarker } },
            multipleChoiceConfiguration: { showOptionSelectAll: true },
        });
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [statuses] }).create()) as GroupUIFilter;
        await open(filter);

        await page.getByRole('option', { name: 'Status' }).click();
        await page.getByRole('option', { name: 'Selecteer alles' }).click();
        await expect.poll(() => filter.build()).toEqual({ status: { $in: ['actief', 'gestopt'] } });

        await page.getByRole('option', { name: 'Selecteer alles' }).click();
        await expect.poll(() => filter.filters).toHaveLength(0);

        await page.getByRole('combobox', { name: 'Zoeken' }).fill('act');
        await expect.poll(() => [...document.querySelectorAll('.st-menu-item .label')].map(label => label.textContent)).toEqual(['Actief']);
    });

    test('deletes the filter of the table that is opened', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await page.getByRole('option', { name: 'Leeftijd', exact: true }).click();
        // A cleared field removes a number filter that is already in the table
        await page.getByRole('textbox', { name: 'Leeftijd' }).fill('');
        await userEvent.keyboard('{Enter}');

        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['welpen'] } });
    });

    test('scrolls a long list inside the sheet, which keeps a margin to the bottom of the window', async () => {
        const many = new GroupUIFilterBuilder({
            icon: 'category',
            builders: Array.from({ length: 40 }, (_, index) => new StringFilterBuilder({ key: `field${index}`, name: `Veld ${index}`, icon: 'text-style' })),
        });
        await open(reactive<object>(many.create()) as GroupUIFilter);

        const body = document.querySelector('.st-menu .body') as HTMLElement;
        await expect.poll(() => body.scrollHeight > body.clientHeight).toBe(true);
        // The same 15 px as between the button and the sheet
        const sheet = document.querySelector('.positionable-sheet > div:first-child')!.getBoundingClientRect();
        expect(window.innerHeight - sheet.bottom).toBeCloseTo(15, 0);
    });

    test('above a button at the bottom of the window, keeps a margin to the top of the window', async () => {
        const many = new GroupUIFilterBuilder({
            icon: 'category',
            builders: Array.from({ length: 40 }, (_, index) => new StringFilterBuilder({ key: `field${index}`, name: `Veld ${index}`, icon: 'text-style' })),
        });
        const filter = reactive<object>(many.create()) as GroupUIFilter;
        const Opener = defineComponent({
            setup() {
                const { presentPositionableSheet } = usePositionableSheet();
                const openSheet = (event: MouseEvent) => presentPositionableSheet(event, {
                    // eslint-disable-next-line stamhoofd/async-component-with-properties
                    components: [new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(UIFilterSheetRootView, { filter }) })],
                }, { width: filterSheetWidth });
                return () => h('button', { type: 'button', style: { position: 'fixed', bottom: '10px', left: '10px' }, onClick: openSheet }, 'Open');
            },
        });
        await renderInModalStack(new ComponentWithProperties(Opener));
        await page.getByRole('button', { name: 'Open' }).click();

        const body = () => document.querySelector<HTMLElement>('.st-menu .body');
        await expect.poll(() => !!body() && body()!.scrollHeight > body()!.clientHeight).toBe(true);
        const sheet = document.querySelector('.positionable-sheet > div:first-child')!.getBoundingClientRect();
        expect(sheet.top).toBeCloseTo(15, 0);
    });

    test('lists the filter group (en/of) in a relation without a title, also when its last group of filters has one', async () => {
        const titled = new GroupUIFilterBuilder({
            name: 'inschrijving',
            icon: 'links',
            builderGroups: [{ builders: [age] }, { title: 'Contactgegevens', builders: [email] }],
            wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
        });
        // eslint-disable-next-line stamhoofd/async-component-with-properties
        await openInFilterSheet(new ComponentWithProperties(UIFilterSheetRootView, { filter: titled.create(), nested: true, title: 'Inschrijving' }));
        await expect.element(page.getByRole('option', { name: 'Filtergroep (en/of)' })).toBeVisible();

        expect(sections()).toEqual([
            { title: undefined, items: ['Leeftijd'] },
            { title: 'Contactgegevens', items: ['E-mailadres'] },
            { title: undefined, items: ['Filtergroep (en/of)'] },
        ]);
    });

    test('insets and rounds the highlighted row like a context menu', async () => {
        await open(readFilter(null));
        // The selected row only gets its background after a key
        await userEvent.keyboard('{ArrowDown}');

        await expect.poll(() => document.querySelector('.st-menu-item[data-active]')).not.toBeNull();
        const row = document.querySelector('.st-menu-item[data-active]')!;

        const sheet = document.querySelector('.st-menu')!.closest('.positionable-sheet > div')!;
        const sheetStyle = getComputedStyle(sheet);
        const sheetInnerLeft = sheet.getBoundingClientRect().left + parseFloat(sheetStyle.borderLeftWidth);
        const inset = row.getBoundingClientRect().left - sheetInnerLeft;
        const sheetRadius = parseFloat(sheetStyle.borderTopLeftRadius);
        const rowRadius = parseFloat(getComputedStyle(row).borderTopLeftRadius);

        // The values of ContextMenuView
        expect({ sheetRadius, inset, rowRadius, rowHeight: row.getBoundingClientRect().height }).toEqual({ sheetRadius: 16, inset: 7, rowRadius: 9, rowHeight: 32 });
    });
});

describe('UIFilterSheetRootView with the keyboard', () => {
    const search = () => document.querySelector<HTMLInputElement>('input[data-testid="menu-search"]');
    const selected = () => document.querySelector('[role=option][aria-selected=true] .label')?.textContent ?? null;
    const sheet = () => document.querySelector('.positionable-sheet');

    test('goes back to the filters with Escape in a filter, with that filter selected, and closes the sheet with Escape in the filters', async () => {
        const filter = readFilter(null);
        await open(filter);

        await userEvent.keyboard('leef{ArrowDown}{Enter}');
        await expect.element(page.getByRole('heading', { name: 'Leeftijd' }), { timeout: 5000 }).toBeVisible();
        await expect.element(page.getByRole('textbox', { name: 'Leeftijd' })).toHaveFocus();

        await userEvent.keyboard('{Escape}');
        await expect.poll(() => page.getByRole('heading', { name: 'Leeftijd' }).query()).toBeNull();
        expect(sheet()).not.toBeNull();
        await expect.poll(() => document.activeElement).toBe(search());
        expect(search()!.value).toBe('leef');
        expect(selected()).toBe('Leeftijd');
        expect(filter.filters).toHaveLength(0);

        // The first Escape clears the search query, the next one closes the sheet
        await userEvent.keyboard('{Escape}');
        expect(search()!.value).toBe('');
        expect(sheet()).not.toBeNull();
        await userEvent.keyboard('{Escape}');
        await expect.poll(() => sheet()).toBeNull();
    });

    test('shows the selected row of the next view right away after Enter, like :focus-visible', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('leef{Enter}');
        const list = page.getByRole('listbox', { name: 'Leeftijdsgroep' });
        await expect.element(list, { timeout: 5000 }).toBeVisible();
        const label = (selector: string) => list.element().querySelector(`${selector} .label`)?.textContent ?? null;

        await expect.poll(() => label('[aria-selected=true]')).not.toBeNull();
        expect(label('.st-menu-item[data-active]')).toBe(label('[aria-selected=true]'));
    });

    test('goes back with Backspace in the empty field of a filter, and only deletes text while the field has text', async () => {
        const filter = readFilter(null);
        await open(filter);

        await userEvent.keyboard('{ArrowDown}{Enter}');
        await expect.element(page.getByRole('heading', { name: 'Leeftijd' }), { timeout: 5000 }).toBeVisible();
        const field = page.getByRole('textbox', { name: 'Leeftijd' });
        await expect.element(field).toHaveFocus();

        await userEvent.keyboard('7{Backspace}');
        await expect.element(field).toHaveValue('');
        expect(page.getByRole('heading', { name: 'Leeftijd' }).query()).not.toBeNull();

        await userEvent.keyboard('{Backspace}');
        await expect.poll(() => page.getByRole('heading', { name: 'Leeftijd' }).query()).toBeNull();
        await expect.poll(() => document.activeElement).toBe(search());
        expect(selected()).toBe('Leeftijd');
        expect(filter.filters).toHaveLength(0);

        // Backspace in the empty search field of the filters keeps the sheet open
        await userEvent.keyboard('{Backspace}');
        expect(sheet()).not.toBeNull();
    });

    test('goes back with Backspace in the empty search field of a choice filter', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('{Enter}');
        await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();
        await userEvent.keyboard('w{Backspace}');
        expect(page.getByRole('heading', { name: 'Leeftijdsgroep' }).query()).not.toBeNull();

        await userEvent.keyboard('{Backspace}');
        await expect.poll(() => page.getByRole('heading', { name: 'Leeftijdsgroep' }).query()).toBeNull();
        await expect.poll(() => document.activeElement).toBe(search());
        expect(selected()).toBe('Leeftijdsgroep');
    });

    test('adds a choice filter with only the keyboard, and selects that filter again after its search was cleared', async () => {
        // The choice filter is not the first filter, so the selection after going back is not the default selection
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [name, ageGroups] }).create()) as GroupUIFilter;
        await open(filter);

        await userEvent.keyboard('leef{Enter}');
        await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();
        await userEvent.keyboard('kap ');
        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['kapoenen'] } });
        expect(search()!.value).toBe('kap');

        await userEvent.keyboard('{Escape}{Escape}');
        await expect.poll(() => page.getByRole('heading', { name: 'Leeftijdsgroep' }).query()).toBeNull();
        await expect.poll(() => document.activeElement).toBe(search());
        // Saving the filter cleared the search query of the filters
        expect(search()!.value).toBe('');
        await expect.poll(() => selected()).toBe('Leeftijdsgroep');

        await userEvent.keyboard('{Escape}');
        await expect.poll(() => sheet()).toBeNull();
        expect(filter.build()).toEqual({ groupId: { $in: ['kapoenen'] } });
    });

    describe('in a relation filter, where the server searches the values', () => {
        const groupNames = ['Kapoenen', 'Welpen', 'Jong Givers', 'Givers'];
        const requestedSearches: (string | null)[] = [];
        const groupRelation = new RelationFilterBuilder<string>({
            key: 'groupId',
            name: 'Leeftijdsgroep',
            icon: 'group',
            relationFetcher: new RelationFetcher<{ id: string; name: string }, string>({
                fetcher: {
                    // Like the API, it searches the exact text
                    fetch: async (data) => {
                        requestedSearches.push(data.search);
                        return { results: groupNames
                            .filter(groupName => groupName.toLocaleLowerCase().includes(data.search?.toLocaleLowerCase() ?? ''))
                            .map(groupName => ({ id: groupName.toLowerCase(), name: groupName })) };
                    },
                    fetchCount: async () => groupNames.length,
                },
                getName: group => group.name,
                getValue: group => group.id,
            }),
        });
        const groupRoot = new GroupUIFilterBuilder({ builders: [name, groupRelation] });
        const options = () => [...document.querySelectorAll('.st-menu-item .label')].map(label => label.textContent!.trim());

        test('“leef”, Enter, “kap” and a space ticks Kapoenen, and every Escape after that takes one step back', async () => {
            const filter = reactive<object>(groupRoot.create()) as GroupUIFilter;
            await open(filter);

            await userEvent.keyboard('leef{Enter}');
            await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();
            await userEvent.keyboard('kap');
            // Search is debounced
            await expect.poll(() => options(), { timeout: 5000 }).toEqual(['Kapoenen']);
            await expect.poll(() => selected()).toBe('Kapoenen');

            await userEvent.keyboard(' ');
            await expect.poll(() => filter.build()).toEqual({ groupId: { $: '$rel', name: 'Kapoenen', value: 'kapoenen' } });
            expect(search()!.value).toBe('kap');

            // The first Escape clears the query and stays
            await userEvent.keyboard('{Escape}');
            expect(search()!.value).toBe('');
            expect(page.getByRole('heading', { name: 'Leeftijdsgroep' }).query()).not.toBeNull();

            // The next one goes back to the filters, where saving the filter cleared the query
            await userEvent.keyboard('{Escape}');
            await expect.poll(() => page.getByRole('heading', { name: 'Leeftijdsgroep' }).query()).toBeNull();
            await expect.poll(() => document.activeElement).toBe(search());
            expect(search()!.value).toBe('');
            await expect.poll(() => selected()).toBe('Leeftijdsgroep');

            await userEvent.keyboard('{Escape}');
            await expect.poll(() => sheet()).toBeNull();
            expect(filter.build()).toEqual({ groupId: { $: '$rel', name: 'Kapoenen', value: 'kapoenen' } });
        });

        test('keeps a space as text when a value continues with a space after the query, and finds the same values with that space', async () => {
            const filter = reactive<object>(groupRoot.create()) as GroupUIFilter;
            await open(filter);

            await userEvent.keyboard('leef{Enter}');
            await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();
            await userEvent.keyboard('jong');
            await expect.poll(() => options(), { timeout: 5000 }).toEqual(['Jong Givers']);

            const searches = requestedSearches.length;
            await userEvent.keyboard(' ');
            expect(search()!.value).toBe('jong ');
            expect(filter.filters).toHaveLength(0);
            // Without the space, the query stays the same, so the values do not load again
            await new Promise(resolve => setTimeout(resolve, 700));
            expect(requestedSearches.length).toBe(searches);
            expect(options()).toEqual(['Jong Givers']);
        });

        test('ticks Kapoenen when “kap” and the space are typed before the server found it', async () => {
            const filter = reactive<object>(groupRoot.create()) as GroupUIFilter;
            await open(filter);

            await userEvent.keyboard('leef{Enter}');
            await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();
            await expect.poll(() => options(), { timeout: 5000 }).toEqual(groupNames);
            await userEvent.keyboard('kap ');
            expect(options()).toEqual([]);

            await expect.poll(() => filter.build(), { timeout: 5000 }).toEqual({ groupId: { $: '$rel', name: 'Kapoenen', value: 'kapoenen' } });
            expect(search()!.value).toBe('kap');
        });

        test('ticks Kapoenen when “kap” and Enter are typed before the server found it', async () => {
            const filter = reactive<object>(groupRoot.create()) as GroupUIFilter;
            await open(filter);

            await userEvent.keyboard('leef{Enter}');
            await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();
            await expect.poll(() => options(), { timeout: 5000 }).toEqual(groupNames);
            await userEvent.keyboard('kap{Enter}');
            expect(options()).toEqual([]);

            await expect.poll(() => filter.build(), { timeout: 5000 }).toEqual({ groupId: { $: '$rel', name: 'Kapoenen', value: 'kapoenen' } });
            expect(search()!.value).toBe('kap');
        });
    });
});

type Activity = { id: string; name: string; count: number | null };

const activities: Activity[] = ['Weekend', 'Kamp', 'Bivak', 'Dagtocht', 'Spaghettiavond'].map((name, index) => ({
    id: name.toLowerCase(),
    name,
    count: index === 0 ? null : index * 10,
}));

/** Returns the activities that match the search, two per page. Like the API, a full page always has a next page. */
function createActivitiesFetcher(requestedFilters: StamhoofdFilter[] = [], requestedSearches: (string | null)[] = []): ObjectFetcher<Activity> {
    return {
        fetch: async (data) => {
            requestedFilters.push(data.filter);
            requestedSearches.push(data.search);
            const search = data.search?.toLocaleLowerCase() ?? '';
            const matches = activities.filter(activity => activity.name.toLocaleLowerCase().includes(search));
            const offset = (data.pageFilter as { offset: number } | null)?.offset ?? 0;
            const results = matches.slice(offset, offset + data.limit);
            const next = results.length === data.limit
                ? new LimitedFilteredRequest({ filter: data.filter, pageFilter: { offset: offset + data.limit }, sort: data.sort, limit: data.limit, search: data.search })
                : undefined;
            return { results, next };
        },
        fetchCount: async () => activities.length,
    };
}

function createActivityBuilder({ name = 'Activiteit', subFilter, withDescription, withPeriod, requestedFilters, requestedSearches }: { name?: string; subFilter?: RelationFetcherSubFilter; withDescription?: boolean; withPeriod?: boolean; requestedFilters?: StamhoofdFilter[]; requestedSearches?: (string | null)[] } = {}) {
    return new RelationFilterBuilder<string>({
        key: 'activityId',
        name,
        icon: 'event',
        relationFetcher: new RelationFetcher<Activity, string>({
            fetcher: createActivitiesFetcher(requestedFilters, requestedSearches),
            getName: withPeriod ? activity => `${activity.name} (2025-2026)` : activity => activity.name,
            getListName: withPeriod ? activity => activity.name : undefined,
            getValue: activity => activity.id,
            getCount: activity => activity.count,
            getDescription: withDescription ? activity => `Beschrijving ${activity.name}` : undefined,
            limit: 2,
            subFilter,
        }),
        defaultOptions: [{ name: 'Geen activiteit', value: null as unknown as string }],
    });
}

const relationRoot = new GroupUIFilterBuilder({
    icon: 'category',
    builders: [
        createActivityBuilder(),
        createActivityBuilder({ name: 'Activiteit met datum', withDescription: true }),
    ],
});

function createPeriods({ loaded, ...options }: { isRequired?: boolean; findDefaultOption?: (option: RelationFetcherSubFilterOption) => boolean; loaded?: () => Promise<void> } = {}) {
    // Named like real periods: the options show without the name of the sub filter
    const periods: RelationFetcherSubFilterOption[] = [{ name: 'Werkjaar 2025-2026', filter: { periodId: '2025' } }, { name: 'Werkjaar 2024-2025', filter: { periodId: '2024' } }];
    return new RelationFetcherSubFilter({
        name: 'Werkjaar',
        getOptions: loaded ? () => loaded().then(() => periods) : () => periods,
        ...options,
    });
}

/** The items of a menu with checkmarks, such as the options of a sub filter. */
function checkmarkItems() {
    return [...document.querySelectorAll('.st-menu-item')].map(item => ({
        label: item.querySelector('.label')!.textContent!.trim(),
        checked: item.getAttribute('aria-checked') === 'true',
    }));
}

/** The label of every option, with the text of its count or of another part such as the description. */
function optionLabels(detail = '.count') {
    return [...document.querySelectorAll('.st-menu-item')].map(item => [item.querySelector('.label')!.textContent, item.querySelector(detail)?.textContent ?? null]);
}

describe('UIFilterSheetRootView with a relation filter', () => {
    test('loads the values page by page, with their count, and edits the table live', async () => {
        const filter = reactive<object>(relationRoot.create()) as GroupUIFilter;
        await open(filter);

        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();

        // The spinner stays visible in the short list, so every page loads
        await expect.poll(() => optionLabels(), { timeout: 5000 }).toEqual([
            ['Geen activiteit', null],
            ['Weekend', null],
            ['Kamp', '10'],
            ['Bivak', '20'],
            ['Dagtocht', '30'],
            ['Spaghettiavond', '40'],
        ]);
        await expect.poll(() => document.querySelector('.st-menu .loader')).toBeNull();

        await page.getByRole('option', { name: 'Kamp' }).click();
        await expect.poll(() => filter.build()).toEqual({ activityId: { $: '$rel', name: 'Kamp', value: 'kamp' } });
        await page.getByRole('option', { name: 'Bivak' }).click();
        await expect.poll(() => filter.build()).toEqual({
            activityId: { $in: [{ $: '$rel', name: 'Kamp', value: 'kamp' }, { $: '$rel', name: 'Bivak', value: 'bivak' }] },
        });
    });

    test('searches the values on the server and keeps selected values that match', async () => {
        const filter = reactive<object>(relationRoot.fromFilter({ activityId: { $: '$rel', name: 'Kamp', value: 'kamp' } })!) as GroupUIFilter;
        await open(filter);

        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();
        await page.getByRole('combobox', { name: 'Zoeken' }).fill('a');
        // Search is debounced
        await expect.poll(() => optionLabels().map(([label]) => label), { timeout: 5000 }).toEqual(['Geen activiteit', 'Kamp', 'Bivak', 'Dagtocht', 'Spaghettiavond']);
        await expect.element(page.getByRole('option', { name: 'Kamp' })).toHaveAttribute('aria-checked', 'true');

        // A selected value that is not in the results only shows while it matches the search
        await page.getByRole('combobox', { name: 'Zoeken' }).fill('weekend');
        await expect.poll(() => optionLabels().map(([label]) => label), { timeout: 5000 }).toEqual(['Weekend']);
    });

    test('searches without the spaces around the search query, which stay in the field', async () => {
        const requestedSearches: (string | null)[] = [];
        const builder = createActivityBuilder({ requestedSearches });
        await open(reactive<object>(new GroupUIFilterBuilder({ builders: [builder] }).create()) as GroupUIFilter);

        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();
        const search = page.getByRole('combobox', { name: 'Zoeken' });
        await search.fill(' kam ');
        await expect.poll(() => optionLabels().map(([label]) => label), { timeout: 5000 }).toEqual(['Kamp']);
        await expect.element(search).toHaveValue(' kam ');
        expect(requestedSearches.at(-1)).toBe('kam');
    });

    test('shows the description of each value in the compact view', async () => {
        const filter = reactive<object>(relationRoot.create()) as GroupUIFilter;
        await open(filter);

        await page.getByRole('option', { name: 'Activiteit met datum' }).click();

        await expect.poll(() => optionLabels('.description'), { timeout: 5000 }).toEqual([
            ['Geen activiteit', null],
            ['Weekend', 'Beschrijving Weekend'],
            ['Kamp', 'Beschrijving Kamp'],
            ['Bivak', 'Beschrijving Bivak'],
            ['Dagtocht', 'Beschrijving Dagtocht'],
            ['Spaghettiavond', 'Beschrijving Spaghettiavond'],
        ]);
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();

        await page.getByRole('option', { name: 'Kamp Beschrijving Kamp' }).click();
        await expect.poll(() => filter.build()).toEqual({ activityId: { $: '$rel', name: 'Kamp', value: 'kamp' } });
    });

    test('narrows the values to the chosen option of a sub filter, such as a period', async () => {
        const requestedFilters: StamhoofdFilter[] = [];
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [createActivityBuilder({ subFilter: createPeriods(), requestedFilters })] }).create()) as GroupUIFilter;
        await open(filter);
        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();

        await expect.poll(() => sections()[0], { timeout: 5000 }).toEqual({ title: 'Werkjaar', items: ['Geen filter'] });
        await page.getByRole('option', { name: 'Geen filter' }).click();
        await expect.poll(() => checkmarkItems()).toEqual([
            { label: 'Geen filter', checked: true },
            { label: '2025-2026', checked: false },
            { label: '2024-2025', checked: false },
        ]);
        await page.getByRole('option', { name: '2025-2026' }).click();

        await expect.poll(() => sections()[0]).toEqual({ title: 'Werkjaar', items: ['2025-2026'] });
        await expect.poll(() => requestedFilters.at(-1)).toEqual({ periodId: '2025' });

        // The period only narrows the list: a ticked value is the filter
        await page.getByRole('option', { name: 'Kamp' }).click();
        await expect.poll(() => filter.build()).toEqual({ activityId: { $: '$rel', name: 'Kamp', value: 'kamp' } });
    });

    test('checks only the chosen period when another period has the same name without Werkjaar', async () => {
        const subFilter = new RelationFetcherSubFilter({
            name: 'Werkjaar',
            getOptions: () => [{ name: 'Werkjaar 2025-2026', filter: { periodId: '2025' } }, { name: '2025-2026', filter: { periodId: 'custom' } }],
        });
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [createActivityBuilder({ subFilter })] }).create()) as GroupUIFilter;
        await open(filter);
        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();

        await expect.poll(() => sections()[0], { timeout: 5000 }).toEqual({ title: 'Werkjaar', items: ['Geen filter'] });
        await page.getByRole('option', { name: 'Geen filter' }).click();
        await page.getByRole('option', { name: '2025-2026' }).last().click();

        await page.getByRole('option', { name: '2025-2026' }).first().click();
        await expect.poll(() => checkmarkItems()).toEqual([
            { label: 'Geen filter', checked: false },
            { label: '2025-2026', checked: false },
            { label: '2025-2026', checked: true },
        ]);
    });

    test('leaves out of the values what the chosen option of the sub filter already says, but keeps it in the filter', async () => {
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [createActivityBuilder({ subFilter: createPeriods(), withPeriod: true })] }).create()) as GroupUIFilter;
        await open(filter);
        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();

        await expect.poll(() => optionLabels().map(([label]) => label), { timeout: 5000 }).toContain('Kamp (2025-2026)');
        await page.getByRole('option', { name: 'Geen filter' }).click();
        await page.getByRole('option', { name: '2025-2026' }).click();
        await expect.poll(() => optionLabels().map(([label]) => label)).toContain('Kamp');

        // While searching, the chosen period is hidden, so the values show it again
        await page.getByRole('combobox').fill('Kam');
        await expect.poll(() => optionLabels().map(([label]) => label)).toContain('Kamp (2025-2026)');
        await page.getByRole('combobox').fill('');
        await expect.poll(() => optionLabels().map(([label]) => label)).toContain('Kamp');

        await page.getByRole('option', { name: 'Kamp' }).click();
        await expect.poll(() => filter.build()).toEqual({ activityId: { $: '$rel', name: 'Kamp (2025-2026)', value: 'kamp' } });
    });

    test('shows the values without a sub filter when its options fail to load', async () => {
        const requestedFilters: StamhoofdFilter[] = [];
        const subFilter = createPeriods({ isRequired: true, loaded: () => Promise.reject(new Error('Network error')) });
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [createActivityBuilder({ subFilter, requestedFilters })] }).create()) as GroupUIFilter;
        await open(filter);
        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();

        await expect.poll(() => optionLabels().map(([label]) => label), { timeout: 5000 }).toContain('Kamp');
        expect(requestedFilters[0]).toBeNull();
        expect(sections()[0].title).toBeUndefined();
    });

    test('loads the values of the default option of a required sub filter first, also after searching', async () => {
        const requestedFilters: StamhoofdFilter[] = [];
        let resolveOptions!: () => void;
        const optionsLoaded = new Promise<void>((resolve) => {
            resolveOptions = resolve;
        });
        const subFilter = createPeriods({ isRequired: true, findDefaultOption: option => option.name === '2024-2025', loaded: () => optionsLoaded });
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [createActivityBuilder({ subFilter, requestedFilters })] }).create()) as GroupUIFilter;
        await open(filter);
        await page.getByRole('option', { name: 'Activiteit', exact: true }).click();
        await expect.element(page.getByRole('heading', { name: 'Activiteit', exact: true }), { timeout: 5000 }).toBeVisible();

        await userEvent.keyboard('k');
        await new Promise(resolve => setTimeout(resolve, 800));
        expect(requestedFilters).toEqual([]);

        resolveOptions();
        // The search matches Weekend and Kamp
        await expect.poll(() => optionLabels().map(([label]) => label), { timeout: 5000 }).toContain('Kamp');
        expect(requestedFilters.length).toBeGreaterThan(0);
        expect(requestedFilters.every(f => isEqualFilter(f, { periodId: '2024' }))).toBe(true);

        // While searching, the first value is selected instead of the sub filter
        expect(document.querySelector('.st-menu-item[aria-selected=true] .label')?.textContent?.trim()).toBe('Weekend');
        await userEvent.keyboard('{Backspace}');
        await expect.poll(() => sections()[0]).toEqual({ title: 'Werkjaar', items: ['2024-2025'] });

        // A required sub filter has no “Geen filter”
        await page.getByRole('option', { name: '2024-2025' }).click();
        await expect.poll(() => checkmarkItems()).toEqual([
            { label: '2025-2026', checked: false },
            { label: '2024-2025', checked: true },
        ]);
    });
});

describe('UIFilterSheetRootView with groups as values', () => {
    const photo = Image.create({ source: new File({ id: 'photo', server: 'https://files.example.com', path: 'kapoenen.jpg', size: 1000 }) });
    const groups = [
        Group.create({ id: 'kapoenen', settings: GroupSettings.create({ name: new TranslatedString('Kapoenen'), squarePhoto: photo }) }),
        Group.create({ id: 'jong-givers', settings: GroupSettings.create({ name: new TranslatedString('Jong Givers') }) }),
    ];
    // Like useGroupsRelationFetcher: the square photo, or else the initials of the group
    const groupBuilder = new RelationFilterBuilder<string>({
        key: 'groupId',
        name: 'Leeftijdsgroep',
        icon: 'group',
        relationFetcher: new RelationFetcher<Group, string>({
            fetcher: { fetch: async () => ({ results: groups }), fetchCount: async () => groups.length },
            getName: group => group.settings.name.toString(),
            getValue: group => group.id,
            getImage: group => group.settings.squarePhoto,
            getInitials: getGroupInitials,
        }),
    });

    function thumbnail(label: string) {
        const item = [...document.querySelectorAll('.st-menu-item')].find(item => item.querySelector('.label')?.textContent?.trim() === label);
        return item?.querySelector<HTMLElement>('.st-thumbnail') ?? null;
    }

    test('shows the initials of a group without a photo, in the color of the group', async () => {
        const filter = reactive<object>(new GroupUIFilterBuilder({ builders: [groupBuilder] }).create()) as GroupUIFilter;
        await open(filter);
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();

        await expect.poll(() => thumbnail('Jong Givers')?.dataset.kind, { timeout: 5000 }).toBe('initials');
        const initials = thumbnail('Jong Givers')!;
        expect(initials.querySelector('.initials')?.getAttribute('data-initials')).toBe('JG');
        // As large as the group avatars in the sidebar
        expect(initials.getBoundingClientRect().width).toBe(20);
        expect(initials.hasAttribute('data-colored')).toBe(true);
        expect(getGroupInitials(groups[1])?.color).toBe(ColorHelper.getColorForId('jong-givers'));

        await page.getByRole('option', { name: 'Jong Givers' }).click();
        await expect.poll(() => filter.build()).toEqual({ groupId: { $: '$rel', name: 'Jong Givers', value: 'jong-givers' } });
    });

    test.each([
        ['with a mouse', false, 20, 32],
        ['on touch screens', true, 24, 44],
    ])('%s, lines up the names after a logo and after an icon', async (_, touch, thumbnailSize, rowHeight) => {
        const methodBuilder = new MultipleChoiceFilterBuilder({
            name: 'Betaalmethode',
            icon: 'card',
            options: [
                new MultipleChoiceUIFilterOption('Bancontact', 'bancontact', { src: bancontact, icon: 'card' }),
                new MultipleChoiceUIFilterOption('Overschrijving', 'transfer', { icon: 'bank' }),
                new MultipleChoiceUIFilterOption('Jong Givers', 'jong-givers', { initials: { letters: 'JG', color: null } }),
            ],
            wrapper: { method: { $in: FilterWrapperMarker } },
        });
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: 1 });
        try {
            await open(reactive<object>(new GroupUIFilterBuilder({ builders: [methodBuilder] }).create()) as GroupUIFilter);
            await page.getByRole('option', { name: 'Betaalmethode' }).click();
            await expect.element(page.getByRole('option', { name: 'Overschrijving' })).toBeVisible();

            const thumbnails = ['Bancontact', 'Overschrijving', 'Jong Givers'].map(name => thumbnail(name)!);
            const rows = thumbnails.map(element => element.closest('.st-menu-item')!);
            expect(thumbnails.map(element => element.getBoundingClientRect().width)).toEqual([thumbnailSize, thumbnailSize, thumbnailSize]);
            expect(rows.map(row => row.getBoundingClientRect().height)).toEqual([rowHeight, rowHeight, rowHeight]);
            expect(new Set(rows.map(row => row.querySelector('.text')!.getBoundingClientRect().left)).size).toBe(1);
        } finally {
            await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
        }
    });

    test('shows the cover photo of an activity large on the right of its row', async () => {
        // Like useEventGroupsRelationFetcher: the cover photo, which is too small to read before the name. An image the
        // test server serves, so it loads
        const cover = Image.create({ source: new File({ id: 'cover', server: window.location.origin, path: bancontact.replace(/^\//, ''), size: 1000 }) });
        const activities = [
            Group.create({ id: 'weekend', settings: GroupSettings.create({ name: new TranslatedString('Weekend'), coverPhoto: cover }) }),
            Group.create({ id: 'kamp', settings: GroupSettings.create({ name: new TranslatedString('Kamp') }) }),
        ];
        const activityBuilder = new RelationFilterBuilder<string>({
            key: 'groupId',
            name: 'Activiteit',
            icon: 'calendar',
            relationFetcher: new RelationFetcher<Group, string>({
                fetcher: { fetch: async () => ({ results: activities }), fetchCount: async () => activities.length },
                getName: group => group.settings.name.toString(),
                getValue: group => group.id,
                getImage: group => group.settings.coverPhoto,
                largeImage: true,
            }),
        });
        await open(reactive<object>(new GroupUIFilterBuilder({ builders: [activityBuilder] }).create()) as GroupUIFilter);
        await page.getByRole('option', { name: 'Activiteit' }).click();

        await expect.poll(() => thumbnail('Weekend')?.querySelector('img')?.complete, { timeout: 5000 }).toBe(true);
        const weekend = thumbnail('Weekend')!;
        const item = weekend.closest('.st-menu-item')!;
        expect(weekend.dataset.kind).toBe('image');
        expect(weekend.parentElement!.classList.contains('right')).toBe(true);
        expect(weekend.getBoundingClientRect().width).toBe(36);
        expect(weekend.getBoundingClientRect().left).toBeGreaterThan(item.querySelector('.text')!.getBoundingClientRect().right);
        // An activity without a cover photo has no thumbnail
        expect(thumbnail('Kamp')).toBeNull();
    });
});

describe('UIFilterSheetRootView with the options of a choice filter in search results', () => {
    const typeOptions = (types: [string, string][]) => types.map(([name, value]) => new MultipleChoiceUIFilterOption(name, value));
    const payments = new MultipleChoiceFilterBuilder({
        name: 'Betalingen en openstaande bedragen',
        icon: 'flag',
        options: typeOptions([['Nieuwe betalingen', 'PaymentAdded'], ['Verwijderde betalingen', 'PaymentDeleted'], ['Nieuwe openstaande bedragen', 'BalanceItemAdded']]),
        wrapper: { type: { $in: FilterWrapperMarker } },
        searchOptions: true,
    });
    const members = new MultipleChoiceFilterBuilder({
        name: 'Leden',
        icon: 'flag',
        options: typeOptions([['Nieuwe leden', 'MemberAdded'], ['Verwijderde leden', 'MemberDeleted']]),
        wrapper: { type: { $in: FilterWrapperMarker } },
        searchOptions: true,
    });
    const typesRoot = new GroupUIFilterBuilder({
        icon: 'category',
        builderGroups: [{ title: 'Types per categorie', builders: [payments, members] }],
    });

    test('finds the options by their name, or all options by the name of their filter', async () => {
        await open(reactive<object>(typesRoot.create()) as GroupUIFilter);

        await userEvent.keyboard('verwijderd');
        expect(sections()).toEqual([
            { title: 'Betalingen en openstaande bedragen', items: ['Verwijderde betalingen'] },
            { title: 'Leden', items: ['Verwijderde leden'] },
        ]);

        await page.getByRole('combobox', { name: 'Filter op…' }).fill('betaling');
        expect(sections()).toEqual([
            { title: undefined, items: ['Betalingen en openstaande bedragen'] },
            { title: 'Betalingen en openstaande bedragen', items: ['Nieuwe betalingen', 'Verwijderde betalingen', 'Nieuwe openstaande bedragen'] },
        ]);
    });

    test('adds a found option as a filter straight away, and adds the next one to the same filter', async () => {
        const filter = reactive<object>(typesRoot.create()) as GroupUIFilter;
        await open(filter);

        await userEvent.keyboard('verwijderde leden');
        await page.getByRole('option', { name: 'Verwijderde leden' }).click();

        await expect.poll(() => filter.build()).toEqual({ type: { $in: ['MemberDeleted'] } });
        await expect.element(page.getByRole('heading', { name: 'Leden' }), { timeout: 5000 }).toBeVisible();
        await expect.element(page.getByRole('option', { name: 'Verwijderde leden' })).toHaveAttribute('aria-checked', 'true');

        await page.getByRole('button', { name: 'Terug' }).click();
        await page.getByRole('combobox', { name: 'Filter op…' }).fill('nieuwe leden');
        await page.getByRole('option', { name: 'Nieuwe leden' }).click();

        await expect.poll(() => filter.build()).toEqual({ type: { $in: ['MemberDeleted', 'MemberAdded'] } });
        expect(filter.filters).toHaveLength(1);
    });

    test('adds a found option next to a filter with “is not” on the same values, instead of leaving it out', async () => {
        const filter = reactive<object>(typesRoot.fromFilter({ $not: { type: { $in: ['MemberDeleted'] } } })!) as GroupUIFilter;
        expect(filter.filters[0].isInverted).toBe(true);
        await open(filter);

        await userEvent.keyboard('nieuwe leden');
        await page.getByRole('option', { name: 'Nieuwe leden' }).click();

        await expect.poll(() => filter.filters).toHaveLength(2);
        expect(filter.build()).toEqual({ $and: [{ $not: { type: { $in: ['MemberDeleted'] } } }, { type: { $in: ['MemberAdded'] } }] });
    });
});
