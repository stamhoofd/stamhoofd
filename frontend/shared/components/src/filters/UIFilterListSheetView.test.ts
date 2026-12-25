import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, Platform } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { reactive, toRaw } from 'vue';
import { AuditLogTypeCategory, getAuditLogTypeCategoryName } from '#audit-logs/auditLogTypeCategories.ts';
import { openInBottomSheet } from '../../tests/helpers/openInBottomSheet';
import { getAuditLogUIFilterBuilders } from './filterBuilders';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
import { getUIFilterPill } from './UIFilterPillData';
import UIFilterListSheetView from './UIFilterListSheetView.vue';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen', 'Givers'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });
const city = new StringFilterBuilder({ key: 'city', name: 'Gemeente', icon: 'location' });
const missingData = new StringFilterBuilder({ key: 'missing', name: 'Ontbrekende gegevens van een lid die nog ingevuld moeten worden', icon: 'warning' });

// A list of filters without a relation, like a questionnaire
const allergies = new StringFilterBuilder({ key: 'allergies', name: 'Allergieën', icon: 'text-style' });
const questionnaire = new GroupUIFilterBuilder({ name: 'Medische fiche', icon: 'file', builders: [allergies] });

const root = new GroupUIFilterBuilder({
    icon: 'category',
    builders: [ageGroups, age, city, missingData, questionnaire],
});

function readFilter(filter: StamhoofdFilter | null) {
    return reactive<object>(filter ? root.fromFilter(filter)! : root.create()) as GroupUIFilter;
}

/** Opens the view in a bottom sheet with a navigation controller on a phone, like the filter button of a table. */
async function open(filter: GroupUIFilter) {
    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    await openInBottomSheet(() => new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(UIFilterListSheetView, { filter }) }));
    await expect.element(filtersList()).toBeVisible();
}

const pills = () => page.getByTestId('filter-pill');
const bottomSheets = () => [...document.querySelectorAll('.st-bottom-sheet')];
const filtersList = () => page.getByRole('group', { name: 'Filters' });

/** + Filter slides to the list of filters, which loads asynchronously. */
async function openFilterList() {
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();
}

describe('UIFilterListSheetView', () => {
    test('shows the active filters as wide pills without en/of, and Wissen removes all of them', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await expect.element(filtersList()).toBeVisible();
        await expect.element(pills().nth(0)).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
        await expect.element(pills().nth(1)).toHaveTextContent(/Leeftijd\s*≥\s*7/);
        for (const pill of pills().elements()) {
            expect(pill.getAttribute('data-size')).toBe('large');
            expect(pill.getAttribute('data-width')).toBe('full');
        }
        expect(document.querySelector('.st-condition-list .connector, .st-condition-list .mode')).toBeNull();

        await page.getByRole('button', { name: 'Wissen' }).click();

        await expect.poll(() => filter.filters).toHaveLength(0);
        await expect.poll(() => pills().elements()).toHaveLength(0);
        // Without filters there is nothing to clear
        expect(page.getByRole('button', { name: 'Wissen' }).query()).toBeNull();
        await expect.element(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
    });

    test('removes one filter with the cross on its pill', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await page.getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();

        await expect.poll(() => filter.build()).toEqual({ age: { $gte: 7 } });
        await expect.poll(() => pills().elements()).toHaveLength(1);
    });

    test('adds a choice filter on every tick, and back comes back to the filters with the new pill', async () => {
        const filter = readFilter({ age: { $gte: 7 } });
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();

        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { groupId: { $in: ['kapoenen'] } }] });
        await page.getByRole('option', { name: 'Givers' }).click();
        await expect.element(page.getByRole('option', { name: 'Givers' })).toHaveAttribute('aria-checked', 'true');
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();

        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { groupId: { $in: ['kapoenen', 'givers'] } }] });
        await expect.element(pills().nth(0)).toHaveTextContent(/Leeftijd\s*≥\s*7/);
        await expect.element(pills().nth(1)).toHaveTextContent(/Leeftijdsgroep\s*is\s*Kapoenen, Givers/);
    });

    test('adds a question of a questionnaire with Toepassen and goes back to the filters', async () => {
        const filter = readFilter(null);
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Medische fiche' }).click();
        await page.getByRole('option', { name: 'Allergieën' }).click();
        await expect.element(page.getByRole('heading', { name: 'Allergieën' }), { timeout: 5000 }).toBeVisible();
        await userEvent.keyboard('noten');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ allergies: { $contains: 'noten' } });
        await expect.element(pills().nth(0)).toHaveTextContent(/Allergieën/);
    });

    test('+ Filter in the audit log adds a filter next to a filter group with “of” and one condition, instead of inside it', async () => {
        const context = { isPlatform: false, isOrganizationLog: true, platform: Platform.create({}), packages: { members: true, webshops: true } };
        const [auditRoot, ...builders] = getAuditLogUIFilterBuilders(context);
        const users = builders.find(b => b.name === getAuditLogTypeCategoryName(AuditLogTypeCategory.Users, context)) as MultipleChoiceFilterBuilder;
        const usersFilter = users.create();
        usersFilter.selectedOptions = [users.multipleChoiceOptions[0]];
        const orGroup = (auditRoot as GroupUIFilterBuilder).create();
        orGroup.mode = GroupUIFilterMode.Or;
        orGroup.filters = [usersFilter];
        const filter = reactive<object>((auditRoot as GroupUIFilterBuilder).create()) as GroupUIFilter;
        filter.filters.push(orGroup);
        await open(filter);
        // One condition shows no en/of: the pill starts with the name of the condition
        const startsWithCondition = new RegExp('^\\s*' + getUIFilterPill(usersFilter).name!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        await expect.element(pills().nth(0)).toHaveTextContent(startsWithCondition);

        await openFilterList();
        await page.getByRole('option', { name: 'Leden', exact: true }).click();
        await page.getByRole('option', { name: 'Selecteer alles' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => pills().elements().length).toBe(2);
        await expect.element(pills().nth(0)).toHaveTextContent(startsWithCondition);
        expect(filter.mode).toBe(GroupUIFilterMode.And);
        expect(toRaw(filter.filters[0])).toBe(orGroup);
        expect(orGroup.filters).toHaveLength(1);
    });

    test('going back from a choice filter without ticking adds nothing', async () => {
        const filter = readFilter(null);
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await expect.element(page.getByRole('option', { name: 'Welpen' }), { timeout: 5000 }).toBeVisible();
        await page.getByRole('button', { name: 'Terug' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(filtersList()).toBeVisible();
        expect(filter.filters).toHaveLength(0);
        expect(pills().elements()).toHaveLength(0);
    });

    test('adds a text filter and comes back to the filters instead of closing the sheet', async () => {
        const filter = readFilter(null);
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Gemeente' }).click();
        await page.getByTestId('menu-field').fill('Gent');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ city: { $contains: 'Gent' } });
        await expect.poll(() => pills().elements()).toHaveLength(1);
    });

    test('adds a number filter and comes back to the filters', async () => {
        const filter = readFilter(null);
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Leeftijd', exact: true }).click();
        await page.getByRole('textbox', { name: 'Leeftijd' }).fill('7');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.filters).toHaveLength(1);
        await expect.element(pills().nth(0)).toHaveTextContent(/Leeftijd/);
    });

    test('builds a filter group (en/of) in the sheet: each condition comes back to the group, and back from the group to the filters', async () => {
        const filter = readFilter(null);
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        await expect.element(group, { timeout: 5000 }).toBeVisible();
        await expect.element(page.getByRole('heading', { name: 'Filtergroep' })).toBeVisible();

        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(group.getByTestId('condition-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);

        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Gemeente' }).click();
        await page.getByTestId('menu-field').fill('Gent');
        await page.getByRole('button', { name: 'Toepassen' }).click();
        await expect.element(group.getByTestId('condition-pill').nth(1)).toHaveTextContent(/Gemeente\s*bevat\s*Gent/);
        await expect.element(group.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('or');

        // The group has no Toepassen: every change is in the table already
        await expect.poll(() => page.getByRole('button', { name: 'Toepassen' }).elements()).toHaveLength(0);
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ $or: [{ groupId: { $in: ['welpen'] } }, { city: { $contains: 'Gent' } }] });
    });

    test('the value of a pill opens the editor of its filter, which applies every tick and keeps it when going back', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        // The name has no action of its own, so it is not a button
        await expect.element(pills().first()).toBeVisible();
        expect(page.getByRole('button', { name: 'Leeftijdsgroep', exact: true }).elements()).toHaveLength(0);
        await page.getByRole('button', { name: 'Welpen', exact: true }).click();
        await expect.element(page.getByRole('option', { name: 'Welpen' }), { timeout: 5000 }).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('option', { name: 'Givers' }).click();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen', 'givers'] } }, { age: { $gte: 7 } }] });
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();
        await userEvent.keyboard('{Escape}');

        await expect.element(filtersList()).toBeVisible();
        expect(filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen', 'givers'] } }, { age: { $gte: 7 } }] });
        expect(pills().elements()).toHaveLength(2);
    });

    test('a pill whose values are all unticked disappears, and comes back at the same position when ticked again', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await page.getByRole('button', { name: 'Welpen', exact: true }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => filter.build()).toEqual({ age: { $gte: 7 } });
        await page.getByRole('option', { name: 'Givers' }).click();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['givers'] } }, { age: { $gte: 7 } }] });
        await page.getByRole('option', { name: 'Givers' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(filtersList()).toBeVisible();
        expect(filter.build()).toEqual({ age: { $gte: 7 } });
        expect(pills().elements()).toHaveLength(1);
    });

    test('the operator of a pill opens the operators over the sheet, and a choice applies right away', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await pills().first().getByRole('button', { name: 'is', exact: true }).click();
        await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' })).toBeVisible();
        expect(bottomSheets()).toHaveLength(2);
        await page.getByRole('option', { name: 'is niet', exact: true }).click();

        await expect.poll(() => filter.build()).toEqual({ $and: [{ $not: { groupId: { $in: ['welpen'] } } }, { age: { $gte: 7 } }] });
        await expect.poll(bottomSheets).toHaveLength(1);
        await expect.element(filtersList()).toBeVisible();
        await expect.element(pills().first()).toHaveTextContent(/Leeftijdsgroep\s*is niet\s*Welpen/);
    });

    test('a pill of a filter that combines with “or” shows as one filter group', async () => {
        const filter = readFilter({ $or: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await expect.poll(() => pills().elements()).toHaveLength(1);
        await page.getByRole('button', { name: 'Filter verwijderen' }).click();
        await expect.poll(() => filter.filters).toHaveLength(0);
    });

    test('the pill of a filter group opens its conditions in a second bottom sheet, where + Filter adds a condition', async () => {
        const filter = readFilter({ $or: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        (pills().element().querySelector('.value-segment') as HTMLElement).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        await expect.element(group, { timeout: 10_000 }).toBeVisible();
        await expect.element(page.getByRole('heading', { name: 'Filtergroep' })).toBeVisible();
        expect(bottomSheets()).toHaveLength(2);

        // + Filter slides to the filters in the same sheet, and comes back to the group
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('option', { name: 'Gemeente' }).click();
        await page.getByTestId('menu-field').fill('Gent');
        await page.getByRole('button', { name: 'Toepassen' }).click();
        await expect.element(group.getByTestId('condition-pill').nth(2)).toHaveTextContent(/Gemeente\s*bevat\s*Gent/);
        expect(filter.build()).toEqual({ $or: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }, { city: { $contains: 'Gent' } }] });
        expect(bottomSheets()).toHaveLength(2);

        await userEvent.keyboard('{Escape}');
        await expect.poll(bottomSheets).toHaveLength(1);
        await expect.element(filtersList()).toBeVisible();
    });

    test('a long filter stays within the width of the screen', async () => {
        const filter = readFilter({ missing: { $contains: 'Adres en telefoonnummer van de ouders' } });
        await open(filter);

        const pill = pills().element();
        expect(pill.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    });
});
