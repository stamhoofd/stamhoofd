import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, reactive } from 'vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import { usePositionableSheet } from '../tables/usePositionableSheet';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
import UIFilterSheetRootView from './UIFilterSheetRootView.vue';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen', 'Givers'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });
const name = new StringFilterBuilder({ key: 'name', name: 'Naam', icon: 'text-style' });
const email = new StringFilterBuilder({ key: 'email', name: 'E-mailadres', icon: 'email' });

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

const root = new GroupUIFilterBuilder({
    icon: 'category',
    builderGroups: [
        { builders: [ageGroups, age] },
        { title: 'Contactgegevens', builders: [name, email] },
        { title: 'Geavanceerd', builders: [registration] },
    ],
});

function readFilter(filter: StamhoofdFilter | null) {
    return reactive<object>(filter ? root.fromFilter(filter)! : root.create()) as GroupUIFilter;
}

/** Opens the root view in a positionable sheet with a navigation controller, like the filter button of a table. */
function renderSheet(filter: GroupUIFilter) {
    const Opener = defineComponent({
        setup() {
            const { presentPositionableSheet } = usePositionableSheet();
            const openSheet = (event: MouseEvent) => presentPositionableSheet(event, {
                components: [new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(UIFilterSheetRootView, { filter }) })],
            }, { width: 270 });
            return () => h('button', { type: 'button', onClick: openSheet }, 'Open');
        },
    });

    return render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(Opener) },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
}

async function open(filter: GroupUIFilter) {
    await page.viewport(1000, 800);
    renderSheet(filter);
    await page.getByRole('button', { name: 'Open' }).click();
    await expect.element(page.getByRole('combobox', { name: 'Filter op…' })).toBeInTheDocument();
}

function sections() {
    return [...document.querySelectorAll('.st-menu-section')].map(section => ({
        title: section.querySelector('.title')?.textContent?.trim(),
        items: [...section.querySelectorAll('.st-menu-item .label')].map(label => label.textContent!.trim()),
    }));
}

describe('UIFilterSheetRootView', () => {
    test('lists the groups of the builder in order, with the filter group at the start of the advanced filters', async () => {
        await open(readFilter(null));

        expect(sections()).toEqual([
            { title: undefined, items: ['Leeftijdsgroep', 'Leeftijd'] },
            { title: 'Contactgegevens', items: ['Naam', 'E-mailadres'] },
            { title: 'Geavanceerd', items: ['Filtergroep (en/of)', 'Huidige inschrijving'] },
        ]);
        expect(document.querySelector('.st-menu-item .item-icon .st-icon.group')).not.toBeNull();
        expect(document.querySelectorAll('.st-menu-item .arrow')).toHaveLength(6);
    });

    test('focuses the search field', async () => {
        await open(readFilter(null));

        await expect.poll(() => document.activeElement).toBe(document.querySelector('[data-testid="menu-search"] input, input[data-testid="menu-search"]'));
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

    test('shows that nothing matches the search', async () => {
        await open(readFilter(null));

        await userEvent.keyboard('lidnummer');

        expect(sections()).toEqual([]);
        await expect.element(page.getByText('Geen resultaten')).toBeVisible();
    });

    test('slides to the editor of a chosen filter, goes back with the back arrow and adds the filter', async () => {
        const filter = readFilter(null);
        await open(filter);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        // The editor loads asynchronously
        await expect.element(page.getByText('Kapoenen'), { timeout: 5000 }).toBeVisible();

        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
        expect(filter.filters).toHaveLength(0);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByText('Welpen').click();
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['welpen'] } });
        // Back in the list to add another filter
        await expect.element(page.getByRole('option', { name: 'Leeftijd', exact: true })).toBeVisible();
    });

    test('adds a filter found inside a relation wrapped in that relation', async () => {
        const filter = readFilter({ age: { $gte: 7 } });
        await open(filter);

        await userEvent.keyboard('standaard');
        await page.getByRole('option', { name: 'Standaard leeftijdsgroep' }).click();
        await page.getByText('Kapoenen').click();
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({
            $and: [
                { age: { $gte: 7 } },
                { registrations: { $elemMatch: { defaultAgeGroupId: { $in: ['kapoenen'] } } } },
            ],
        });
    });

    test('edits the filter of the table instead of adding a second one', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        await open(filter);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByText('Givers').click();
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen', 'givers'] } }, { age: { $gte: 7 } }] });
    });
});
