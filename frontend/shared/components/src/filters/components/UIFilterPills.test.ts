import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import TestAppWithModalStackComponent from '../../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../../errors/STErrorsDefault.vue';
import STNavigationBar from '../../navigation/STNavigationBar.vue';
import { h, nextTick, reactive } from 'vue';
import { GroupUIFilter, GroupUIFilterBuilder, GroupUIFilterMode } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import UIFilterPills from './UIFilterPills.vue';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen', 'Jongverkenners', 'Givers'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});

const status = new MultipleChoiceFilterBuilder({
    name: 'Status',
    icon: 'flag',
    options: [
        new MultipleChoiceUIFilterOption('Nieuw', 'created', { icon: 'new', color: 'primary' }),
        new MultipleChoiceUIFilterOption('Betaald', 'paid'),
    ],
    wrapper: { status: { $in: FilterWrapperMarker } },
});

const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });

const registration = new GroupUIFilterBuilder({
    name: 'huidige inschrijving',
    icon: 'links',
    builders: [ageGroups],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});

const root = new GroupUIFilterBuilder({ icon: 'category', builders: [registration, ageGroups, status, age] });

// Reactive like the filter of a table, so the pills update when a filter is removed
function readFilter(filter: StamhoofdFilter) {
    return reactive<object>(root.fromFilter(filter)!) as GroupUIFilter;
}

function renderPills(filter: GroupUIFilter, width = 1000) {
    return render(() => h('div', { style: `width: ${width}px` }, [h(UIFilterPills, { filter })]));
}

type Screen = ReturnType<typeof renderPills>;

function pills(screen: Screen) {
    return [...screen.container.querySelectorAll('.st-filter-pill')] as HTMLElement[];
}

function pillTexts(screen: Screen) {
    return pills(screen).map(pill => [...pill.querySelectorAll('.text')].map(part => part.textContent!.replace(/\s+/g, ' ').trim()));
}

describe('UIFilterPills', () => {
    test('shows one pill per filter of a root group with and', () => {
        const filter = readFilter({
            $and: [
                { groupId: { $in: ['welpen'] } },
                { age: { $gte: 7 } },
                { status: { $in: ['created'] } },
            ],
        });
        const screen = renderPills(filter);

        expect(pillTexts(screen)).toEqual([
            ['Leeftijdsgroep', 'is', 'Welpen'],
            ['Leeftijd', '≥', '7'],
            ['Status', 'is', 'Nieuw'],
        ]);
    });

    test('shows the icon of the filter and the colored icon of a value', () => {
        const screen = renderPills(readFilter({ status: { $in: ['created', 'paid'] } }));
        const [pill] = pills(screen);

        expect(pill.querySelector('.name-segment .st-icon.flag')).not.toBeNull();
        const valueIcons = [...pill.querySelectorAll('.value-prefix .st-icon')];
        expect(valueIcons.map(icon => [icon.classList.contains('new'), icon.getAttribute('data-variant')])).toEqual([[true, 'primary']]);
    });

    test('shows two values in full and counts the others', () => {
        const screen = renderPills(readFilter({ groupId: { $in: ['kapoenen', 'welpen', 'jongverkenners', 'givers'] } }));

        expect(pillTexts(screen)).toEqual([['Leeftijdsgroep', 'is', 'Kapoenen, Welpen +2']]);
    });

    test('truncates the name of a pill that does not fit', async () => {
        const screen = renderPills(readFilter({ $and: [{ groupId: { $in: ['kapoenen', 'welpen'] } }] }), 150);
        await nextTick();
        const [pill] = pills(screen);
        const name = pill.querySelector('.name-segment .text') as HTMLElement;

        expect(pill.getBoundingClientRect().width).toBeLessThanOrEqual(150);
        expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    });

    test('shows a root group with or as one filter group pill', () => {
        const filter = readFilter({
            $or: [
                { groupId: { $in: ['givers'] } },
                { age: { $gt: 16 } },
            ],
        });
        const screen = renderPills(filter);

        expect(pills(screen)).toHaveLength(1);
        expect(pills(screen)[0].querySelector('.name-segment')).toBeNull();
        expect(pillTexts(screen)).toEqual([['Leeftijdsgroep is Givers of Leeftijd > 16']]);
    });

    test('shows a relation as one pill with its conditions', () => {
        const filter = readFilter({ registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } });
        const screen = renderPills(filter);

        expect(pillTexts(screen)).toEqual([['Heeft', 'huidige inschrijving', 'Leeftijdsgroep is Welpen']]);
    });

    test('shows a filter it can not read as an unknown filter that can only be removed', async () => {
        const filter = readFilter({ $and: [{ age: { $gte: 7 } }, { somethingElse: { $eq: 1 } }] });
        const screen = renderPills(filter);

        expect(pillTexts(screen)[1]).toEqual(['Niet ondersteunde filter']);

        await screen.getByRole('button', { name: 'Niet ondersteunde filter verwijderen' }).click();
        expect(filter.build()).toEqual({ age: { $gte: 7 } });
    });

    test('removes one filter with its remove button', async () => {
        const filter = readFilter({
            $and: [
                { groupId: { $in: ['welpen'] } },
                { age: { $gte: 7 } },
                { status: { $in: ['created'] } },
            ],
        });
        const screen = renderPills(filter);

        await screen.getByRole('button', { name: 'Leeftijd verwijderen' }).click();

        expect(pillTexts(screen).map(texts => texts[0])).toEqual(['Leeftijdsgroep', 'Status']);
        expect(filter.build()).toEqual({
            $and: [
                { groupId: { $in: ['welpen'] } },
                { status: { $in: ['created'] } },
            ],
        });
    });

    test('removes a root group with or as a whole', async () => {
        const filter = readFilter({ $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] });
        const screen = renderPills(filter);

        await screen.getByRole('button', { name: 'Filter verwijderen' }).click();

        expect(pills(screen)).toHaveLength(0);
        expect(filter.build()).toBeNull();
    });

    test('removes every filter with Wissen', async () => {
        const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
        const screen = renderPills(filter);

        await screen.getByRole('button', { name: 'Wissen' }).click();

        expect(pills(screen)).toHaveLength(0);
        expect(filter.build()).toBeNull();
    });

    test('emits add with the clicked button', async () => {
        const added: (EventTarget | null)[] = [];
        const filter = readFilter({ age: { $gte: 7 } });
        const screen = render(UIFilterPills, { props: { filter, onAdd: (event: MouseEvent) => added.push(event.currentTarget) } });
        const add = screen.getByRole('button', { name: 'Filter toevoegen' });

        await add.click();

        expect(added).toEqual([add.element()]);
    });

    test('combines filters added after an “of” group with “and” once one filter is left', async () => {
        const filter = readFilter({ $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] });
        filter.filters.splice(1, 1);
        renderPills(filter);
        await nextTick();

        filter.filters.push(age.create());
        expect(filter.mode).toBe(GroupUIFilterMode.And);
    });

    describe('editing a filter', () => {
        function renderInApp(filter: GroupUIFilter) {
            return render(TestAppWithModalStackComponent, {
                props: { root: new ComponentWithProperties(UIFilterPills, { filter }) },
                // The editor views use globals that the app registers in VueGlobalHelper
                global: {
                    config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
                    components: { STErrorsDefault, STNavigationBar },
                    directives: { autofocus: {}, tooltip: {} },
                },
            });
        }

        test('opens the editor of the clicked filter and applies the change', async () => {
            const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Welpen' }).click();
            await page.getByText('Kapoenen').click();

            // Nothing changes before the change is applied
            expect(filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });

            await page.getByRole('button', { name: 'Toepassen' }).click();

            await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen', 'kapoenen'] } }, { age: { $gte: 7 } }] });
        });

        test('chooses between “Heeft” and “Heeft geen” with the operator of a relation', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Heeft', exact: true }).click();
            await expect.element(page.getByRole('heading', { name: 'Huidige inschrijving' }), { timeout: 5000 }).toBeVisible();
            await expect.element(page.getByRole('option', { name: 'Heeft', exact: true })).toHaveAttribute('aria-checked', 'true');
            await page.getByRole('option', { name: 'Heeft geen' }).click();

            await expect.poll(() => filter.build()).toEqual({ $not: { registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } } });
            await expect.element(page.getByRole('button', { name: 'Heeft geen', exact: true })).toBeVisible();
            // The choice closes the menu
            await expect.poll(() => document.querySelector('.st-menu')).toBeNull();
        });

        test('opens the conditions of a relation in a popover with its name', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } });
            renderInApp(filter);

            await page.getByRole('button', { name: 'huidige inschrijving', exact: true }).click();

            await expect.element(page.getByTestId('condition-pill'), { timeout: 5000 }).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
            expect(filter.isInverted).toBe(false);
        });

        test('opens the conditions of a relation in a popover', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ age: { $gte: 7 } }, { registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Leeftijdsgroep is Welpen' }).click();

            const condition = page.getByTestId('condition-pill');
            await expect.element(condition, { timeout: 5000 }).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
            await expect.element(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
        });

        test('removes a relation whose popover closes without conditions', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ age: { $gte: 7 } }, { registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Leeftijdsgroep is Welpen' }).click();
            await page.getByTestId('condition-pill').getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
            // The relation stays until its popover closes
            expect(filter.filters).toHaveLength(2);

            await userEvent.keyboard('{Escape}');

            await expect.poll(() => filter.build()).toEqual({ age: { $gte: 7 } });
        });

        test('removes the filter that is deleted in the editor', async () => {
            const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Welpen' }).click();
            await expect.poll(() => document.querySelector('button.icon.trash')).not.toBeNull();
            (document.querySelector('button.icon.trash') as HTMLElement).click();

            await expect.poll(() => filter.build()).toEqual({ age: { $gte: 7 } });
        });
    });
});
