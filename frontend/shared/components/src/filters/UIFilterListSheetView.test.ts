import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, reactive } from 'vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder, GroupUIFilterMode } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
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
    const Opener = defineComponent({
        setup() {
            const present = usePresent();
            const openSheet = () => present({
                // A test renders the view right away, without loading it asynchronously
                // eslint-disable-next-line stamhoofd/async-component-with-properties
                components: [new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(UIFilterListSheetView, { filter }) })],
                modalDisplayStyle: 'bottom-sheet',
            });
            return () => h('button', { type: 'button', onClick: openSheet }, 'Open');
        },
    });

    await page.viewport(390, 844);
    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(Opener) },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
            provide: { navigation_bottomSheetSurface: STBottomSheet },
        },
    });
    await page.getByRole('button', { name: 'Open' }).click();
    await expect.element(filtersList()).toBeVisible();
}

const pills = () => page.getByTestId('filter-pill');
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

    test('adds a choice filter with Toepassen and goes back to the filters, without changing the table while ticking', async () => {
        const filter = readFilter({ age: { $gte: 7 } });
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' }), { timeout: 5000 }).toBeVisible();

        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();
        await expect.element(page.getByRole('option', { name: 'Givers' })).toHaveAttribute('aria-checked', 'true');
        // The table behind the sheet only changes with Toepassen
        expect(filter.build()).toEqual({ age: { $gte: 7 } });

        await page.getByRole('button', { name: 'Toepassen' }).click();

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

    test('a root that combines with “of” by default, like the audit log, adds a filter as one more “of” condition', async () => {
        const orRoot = new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups, city], defaultMode: GroupUIFilterMode.Or });
        const filter = reactive<object>(orRoot.create()) as GroupUIFilter;
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('button', { name: 'Toepassen' }).click();
        await expect.element(filtersList()).toBeVisible();
        expect(filter.mode).toBe(GroupUIFilterMode.Or);

        await openFilterList();
        await page.getByRole('option', { name: 'Gemeente' }).click();
        await expect.element(page.getByRole('heading', { name: 'Gemeente' }), { timeout: 5000 }).toBeVisible();
        await userEvent.keyboard('Gent');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ $or: [{ groupId: { $in: ['kapoenen'] } }, { city: { $contains: 'Gent' } }] });
        // One filter group pill, because the pills can only be combined with “en”
        await expect.poll(() => pills().elements().length).toBe(1);
    });

    test('going back without Toepassen adds nothing', async () => {
        const filter = readFilter(null);
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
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

    test('builds a filter group (en/of) in the sheet: each Toepassen of a condition comes back to the group, its Toepassen to the filters', async () => {
        const filter = readFilter(null);
        await open(filter);

        await openFilterList();
        await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
        const group = page.getByRole('group', { name: 'Filtergroep' });
        await expect.element(group, { timeout: 5000 }).toBeVisible();
        await expect.element(page.getByRole('heading', { name: 'Filtergroep' })).toBeVisible();

        const toepassen = page.getByRole('button', { name: 'Toepassen' });
        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await toepassen.click();
        await expect.element(group.getByTestId('condition-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);

        await group.getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('listbox', { name: 'Filtergroep' }).getByRole('option', { name: 'Gemeente' }).click();
        await page.getByTestId('menu-field').fill('Gent');
        await toepassen.click();
        await expect.element(group.getByTestId('condition-pill').nth(1)).toHaveTextContent(/Gemeente\s*bevat\s*Gent/);
        await expect.element(group.getByRole('combobox', { name: 'Combineer de voorwaarden met' })).toHaveValue('or');

        // The group view and the editor it came from each have Toepassen while the sheet slides
        await expect.poll(() => toepassen.elements()).toHaveLength(1);
        await toepassen.click();
        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ $or: [{ groupId: { $in: ['welpen'] } }, { city: { $contains: 'Gent' } }] });
    });

    test('the value of a pill opens the editor of its filter, and Toepassen comes back to the filters with the edited pill', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        // The name has no action of its own, so it is not a button
        await expect.element(pills().first()).toBeVisible();
        expect(page.getByRole('button', { name: 'Leeftijdsgroep', exact: true }).elements()).toHaveLength(0);
        await page.getByRole('button', { name: 'Welpen', exact: true }).click();
        await expect.element(page.getByRole('option', { name: 'Welpen' }), { timeout: 5000 }).toHaveAttribute('aria-checked', 'true');
        await page.getByRole('option', { name: 'Givers' }).click();
        expect(filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.element(filtersList()).toBeVisible();
        await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen', 'givers'] } }, { age: { $gte: 7 } }] });
        expect(pills().elements()).toHaveLength(2);
    });

    test('the operator of a pill opens the operators over the sheet, and a choice applies right away', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await pills().first().getByRole('button', { name: 'is', exact: true }).click();
        await page.getByRole('option', { name: 'is niet', exact: true }).click();

        await expect.poll(() => filter.build()).toEqual({ $and: [{ $not: { groupId: { $in: ['welpen'] } } }, { age: { $gte: 7 } }] });
        await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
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

    test('a long filter stays within the width of the screen', async () => {
        const filter = readFilter({ missing: { $contains: 'Adres en telefoonnummer van de ouders' } });
        await open(filter);

        const pill = pills().element();
        expect(pill.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    });
});
