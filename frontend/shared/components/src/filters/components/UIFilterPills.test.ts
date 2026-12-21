import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { beforeAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import TestAppWithModalStackComponent from '../../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../../errors/STErrorsDefault.vue';
import STNavigationBar from '../../navigation/STNavigationBar.vue';
import { h, nextTick, reactive } from 'vue';
import { DateFilterBuilder } from '../DateUIFilter';
import { GroupUIFilter, GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { SimpleNumberFilterBuilder } from '../SimpleNumberUIFilter';
import { StringFilterMode } from '../StringFilterMode';
import { StringFilterBuilder } from '../StringUIFilter';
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

const groups = new MultipleChoiceFilterBuilder({
    name: 'Groep',
    icon: 'group',
    options: [
        new MultipleChoiceUIFilterOption('Jong Givers', 'jong-givers', { initials: { letters: 'JG', color: '#006622' } }),
        new MultipleChoiceUIFilterOption('Welpen', 'welpen', { initials: { letters: 'W', color: null } }),
    ],
    wrapper: { groupIds: { $in: FilterWrapperMarker } },
});

const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });

const email = new StringFilterBuilder({ key: 'email', name: 'E-mailadres', icon: 'email' });

const createdAt = new DateFilterBuilder({ key: 'createdAt', name: 'Aangemaakt op', icon: 'calendar' });

const invoicedAt = new DateFilterBuilder({ key: 'invoicedAt', name: 'Factuurdatum', icon: 'calendar', nullable: true });

const groupAge = new SimpleNumberFilterBuilder({ name: 'Leeftijd van de groep', operator: 'past bij', icon: 'history', wrapper: { minAge: { $lte: FilterWrapperMarker } } });

const registration = new GroupUIFilterBuilder({
    name: 'huidige inschrijving',
    icon: 'links',
    builders: [ageGroups],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});

const root = new GroupUIFilterBuilder({ icon: 'category', builders: [registration, ageGroups, status, groups, age, email, createdAt, invoicedAt, groupAge] });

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

/**
 * The sheet opens below the clicked part of a pill. It starts 15 px to the left of it, so its items line up with the part.
 */
function expectBelow(part: Element) {
    const style = (document.querySelector('.positionable-sheet') as HTMLElement).getAttribute('style') ?? '';
    const bounds = part.getBoundingClientRect();
    const left = Number(/--sheet-position-left: ([\d.-]+)px/.exec(style)?.[1]);
    const top = Number(/--sheet-position-top: ([\d.-]+)px/.exec(style)?.[1]);
    expect(left).toBeCloseTo(bounds.left - 15, 0);
    expect(top).toBeGreaterThan(bounds.bottom);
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

    test('shows the initials of values without an image in a small stack', () => {
        const screen = renderPills(readFilter({ groupIds: { $in: ['jong-givers', 'welpen'] } }));
        const [pill] = pills(screen);
        const thumbnails = [...pill.querySelectorAll<HTMLElement>('.value-prefix .st-thumbnail-stack .st-thumbnail')];

        expect(thumbnails.map(thumbnail => [thumbnail.dataset.kind, thumbnail.querySelector('.initials')?.getAttribute('data-initials')])).toEqual([['initials', 'JG'], ['initials', 'W']]);
        expect(thumbnails.map(thumbnail => thumbnail.getBoundingClientRect().width)).toEqual([14, 14]);
        // The initials are not part of the text of the pill
        expect(pill.textContent!.replace(/\s+/g, '')).toBe('GroepisJongGivers,Welpen');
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
        expect(pillTexts(screen)).toEqual([['of', 'Leeftijdsgroep is Givers of Leeftijd > 16']]);
    });

    test('shows a relation as one pill with its conditions', () => {
        const filter = readFilter({ registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } });
        const screen = renderPills(filter);

        expect(pillTexts(screen)).toEqual([['Heeft', 'huidige inschrijving', 'Leeftijdsgroep is Welpen']]);
    });

    /**
     * The parts of the first pill, and whether each is a button.
     */
    function parts(screen: Screen) {
        return [...pills(screen)[0].querySelectorAll('.segment')].map(part => [/(\w+)-segment/.exec(part.className)![1], part.tagName === 'BUTTON']);
    }

    test.each<[string, StamhoofdFilter, [string, boolean][]]>([
        ['a choice filter', { groupId: { $in: ['welpen'] } }, [['name', false], ['operator', true], ['value', true], ['remove', true]]],
        ['a number filter', { age: { $gte: 7 } }, [['name', false], ['operator', true], ['value', true], ['remove', true]]],
        ['a date filter', { createdAt: { $gt: new Date('2026-03-01T22:59:59.999Z') } }, [['name', false], ['operator', true], ['value', true], ['remove', true]]],
        ['a text filter', { email: { $contains: 'gent' } }, [['name', false], ['operator', true], ['value', true], ['remove', true]]],
        ['a date filter without a date', { invoicedAt: { $eq: null } }, [['name', false], ['operator', true], ['remove', true]]],
        ['a text filter without a value', { $or: [{ email: { $eq: '' } }, { email: { $eq: null } }] }, [['name', false], ['operator', true], ['remove', true]]],
        ['a filter with one operator', { minAge: { $lte: 7 } }, [['name', false], ['operator', false], ['value', true], ['remove', true]]],
        ['a relation', { registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } }, [['operator', true], ['name', true], ['value', true], ['remove', true]]],
        ['a filter group', { $and: [{ $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] }, { status: { $in: ['created'] } }] }, [['operator', true], ['value', true], ['remove', true]]],
        ['a filter group “Niet”', { $and: [{ $not: { $and: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] } }, { status: { $in: ['created'] } }] }, [['name', true], ['value', true], ['remove', true]]],
        ['an unknown filter', { somethingElse: { $eq: 1 } }, [['name', false], ['remove', true]]],
    ])('only gives the parts of %s with their own action a click zone', (_name, stored, expected) => {
        const screen = renderPills(readFilter(stored));

        expect(parts(screen)).toEqual(expected);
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

    describe('editing a filter', () => {
        // The sheets import their views when they open. Importing them up front keeps a slow first import out of the timeouts.
        beforeAll(async () => {
            await Promise.all([
                import('../UIFilterOperatorSheetView.vue'),
                import('../RelationOperatorSheetView.vue'),
                import('../StringUIFilterSheetView.vue'),
                import('../MultipleChoiceUIFilterSheetView.vue'),
                import('../NumberUIFilterSheetView.vue'),
                import('../DateUIFilterSheetView.vue'),
                import('./UIFilterGroupPopover.vue'),
            ]);
        });

        function renderInApp(filter: GroupUIFilter) {
            return render(TestAppWithModalStackComponent, {
                props: { root: new ComponentWithProperties(UIFilterPills, { filter }) },
                // The editor views use globals that the app registers in VueGlobalHelper
                global: {
                    config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text) } as any },
                    components: { STErrorsDefault, STNavigationBar },
                    directives: { autofocus: {}, tooltip: {} },
                },
            });
        }

        function segment(pill: number, name: string) {
            return page.getByTestId('filter-pill').nth(pill).getByRole('button', { name, exact: true });
        }

        test('opens the operators below the operator and saves the chosen one', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
            renderInApp(filter);

            await segment(0, 'is').click();

            const operators = page.getByRole('option');
            await expect.element(operators.nth(0)).toHaveAccessibleName('is');
            await expect.element(operators.nth(0)).toHaveAttribute('aria-checked', 'true');
            await expect.element(operators.nth(1)).toHaveAccessibleName('is niet');
            await expect.element(segment(0, 'is')).toHaveAttribute('aria-expanded', 'true');
            expectBelow(segment(0, 'is').element());

            await operators.nth(1).click();

            await expect.poll(() => filter.build()).toEqual({ $and: [{ $not: { groupId: { $in: ['welpen'] } } }, { age: { $gte: 7 } }] });
            await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
            await expect.element(segment(0, 'is niet')).toHaveAttribute('aria-expanded', 'false');
        });

        test('closes the operators without a change when the current one is chosen', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ age: { $gte: 7 } });
            renderInApp(filter);

            await segment(0, '≥').click();
            const current = page.getByRole('option', { name: 'Groter dan of gelijk aan (≥)', exact: true });
            await expect.element(current).toHaveAttribute('aria-checked', 'true');
            await current.click();

            await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
            expect(filter.build()).toEqual({ age: { $gte: 7 } });
        });

        test('opens the values below the value, without a back arrow, and applies every tick right away', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ age: { $gte: 7 } }, { groupId: { $in: ['welpen'] } }] });
            renderInApp(filter);

            await segment(1, 'Welpen').click();

            await expect.element(page.getByRole('heading', { name: 'Leeftijdsgroep' })).toBeVisible();
            await expect.element(page.getByRole('option', { name: 'Welpen' })).toHaveAttribute('aria-checked', 'true');
            expect(page.getByRole('button', { name: 'Terug' }).elements()).toHaveLength(0);
            await expect.element(segment(1, 'Welpen')).toHaveAttribute('aria-expanded', 'true');
            expectBelow(segment(1, 'Welpen').element());

            await page.getByRole('option', { name: 'Kapoenen' }).click();
            await expect.poll(() => filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { groupId: { $in: ['welpen', 'kapoenen'] } }] });
            await expect.element(page.getByTestId('filter-pill').nth(1)).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen, Kapoenen/);

            // The value stays open while ticking, and closes with the sheet
            await expect.element(segment(1, 'Welpen, Kapoenen')).toHaveAttribute('aria-expanded', 'true');
            await userEvent.keyboard('{Escape}');
            await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
            await expect.element(segment(1, 'Welpen, Kapoenen')).toHaveAttribute('aria-expanded', 'false');
            // The focus goes back to the part of the pill that opened it
            await expect.element(segment(1, 'Welpen, Kapoenen')).toHaveFocus();
        });

        test('opens nothing with the name of a choice filter, and removes the filter when its last value is unticked', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ groupId: { $in: ['welpen'] } });
            renderInApp(filter);

            expect(segment(0, 'Leeftijdsgroep').elements()).toHaveLength(0);
            await page.getByTestId('filter-pill').nth(0).getByText('Leeftijdsgroep', { exact: true }).click();
            // Opening a sheet takes a few frames, so wait before checking that none opened
            await new Promise(resolve => setTimeout(resolve, 300));
            expect(document.querySelector('.positionable-sheet')).toBeNull();

            await segment(0, 'Welpen').click();
            await expect.element(page.getByRole('option', { name: 'Welpen' })).toHaveAttribute('aria-checked', 'true');
            await page.getByRole('option', { name: 'Welpen' }).click();
            await expect.poll(() => filter.build()).toBeNull();
        });

        test('opens the field and the operators of a number filter with its value, with the current value', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
            renderInApp(filter);

            await segment(1, '7').click();

            const field = page.getByRole('textbox', { name: 'Leeftijd' });
            await expect.element(field).toHaveValue('7');
            await expect.element(page.getByRole('option', { name: 'Groter dan of gelijk aan (≥)' })).toHaveAttribute('aria-checked', 'true');
            await expect.element(segment(1, '7')).toHaveAttribute('aria-expanded', 'true');
            expectBelow(segment(1, '7').element());

            await field.fill('9');
            await page.getByRole('option', { name: 'Kleiner dan (<)', exact: true }).click();
            // Nothing changes before the change is applied
            expect(filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
            await page.getByRole('button', { name: 'Toepassen' }).click();

            await expect.poll(() => filter.build()).toEqual({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $lt: 9 } }] });
            await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
        });

        const operatorLabels = () => [...document.querySelectorAll('.positionable-sheet .st-menu-item .label')].map(label => label.textContent!.trim());

        test.each<[string, StamhoofdFilter, string[]]>([
            ['number', { age: { $gte: 7 } }, ['Gelijk aan (=)', 'Niet gelijk aan (≠)', 'Groter dan (>)', 'Groter dan of gelijk aan (≥)', 'Kleiner dan (<)', 'Kleiner dan of gelijk aan (≤)']],
            ['date', { createdAt: { $gt: new Date('2026-03-01T22:59:59.999Z') } }, ['Op', 'Niet op', 'Na', 'Voor']],
            ['nullable date', { invoicedAt: { $gt: new Date('2026-03-01T22:59:59.999Z') } }, ['Op', 'Niet op', 'Na', 'Voor', 'Is leeg', 'Is niet leeg']],
            ['text', { email: { $contains: 'gent' } }, ['Bevat', 'Bevat niet', 'Gelijk aan', 'Niet gelijk aan', 'Is leeg', 'Is niet leeg']],
        ])('shows the same operators in the same order in the operator menu of the pill and the view of a %s filter', async (_type, stored, expected) => {
            await page.viewport(1000, 800);
            renderInApp(readFilter(stored));
            const [operator, value] = page.getByTestId('filter-pill').nth(0).getByRole('button').elements();

            await userEvent.click(operator);
            await expect.poll(operatorLabels).toEqual(expected);
            await userEvent.keyboard('{Escape}');
            await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();

            await userEvent.click(value);
            await expect.poll(operatorLabels).toEqual(expected);
        });

        test('removes a number filter when its field is cleared', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ groupId: { $in: ['welpen'] } }, { age: { $gte: 7 } }] });
            renderInApp(filter);

            await segment(1, '7').click();

            const field = page.getByRole('textbox', { name: 'Leeftijd' });
            await expect.element(field).toHaveValue('7');
            await expect.element(segment(1, '7')).toHaveAttribute('aria-expanded', 'true');

            await field.fill('');
            await page.getByRole('button', { name: 'Toepassen' }).click();

            await expect.poll(() => filter.build()).toEqual({ groupId: { $in: ['welpen'] } });
        });

        test('opens the field of a text filter for an operator that needs a value it does not have yet', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ groupId: { $in: ['welpen'] } });
            const empty = email.create();
            empty.mode = StringFilterMode.Empty;
            filter.filters.push(empty);
            renderInApp(filter);

            await segment(1, 'is leeg').click();
            await page.getByRole('option', { name: 'Bevat', exact: true }).click();

            // Saving “bevat” without a text would remove the filter, so the field opens with the chosen operator
            const field = page.getByTestId('menu-field');
            await expect.element(field).toBeVisible();
            await expect.element(page.getByRole('option', { name: 'Bevat', exact: true })).toHaveAttribute('aria-checked', 'true');
            expect(filter.filters).toHaveLength(2);

            await field.fill('gent');
            await page.getByRole('button', { name: 'Toepassen' }).click();

            await expect.element(page.getByTestId('filter-pill').nth(1)).toHaveTextContent(/E-mailadres\s*bevat\s*gent/);
            await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
            await expect.element(segment(1, 'bevat')).toHaveAttribute('aria-expanded', 'false');
        });

        test.each<[string, StamhoofdFilter]>([
            ['a filter group with “of”', { $and: [{ $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] }, { status: { $in: ['created'] } }] }],
            ['a table filter that combines with “of”', { $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] }],
        ])('opens the popover with the conditions below %s, which shows as open until it closes', async (_name, stored) => {
            await page.viewport(1000, 800);
            const filter = readFilter(stored);
            renderInApp(filter);
            const group = segment(0, 'Leeftijdsgroep is Givers of Leeftijd > 16');

            await group.click();

            await expect.poll(() => document.querySelector('.positionable-sheet')).not.toBeNull();
            await expect.element(group).toHaveAttribute('aria-expanded', 'true');
            expectBelow(group.element());

            await userEvent.keyboard('{Escape}');
            await expect.poll(() => document.querySelector('.positionable-sheet')).toBeNull();
            await expect.element(group).toHaveAttribute('aria-expanded', 'false');
        });

        test('chooses between “Heeft” and “Heeft geen” with the operator of a relation', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Heeft', exact: true }).click();
            await expect.element(page.getByRole('heading', { name: 'Huidige inschrijving' }), { timeout: 5000 }).toBeVisible();
            await expect.element(page.getByRole('button', { name: 'Heeft', exact: true })).toHaveAttribute('aria-expanded', 'true');
            await expect.element(page.getByRole('option', { name: 'Heeft', exact: true })).toHaveAttribute('aria-checked', 'true');
            await page.getByRole('option', { name: 'Heeft geen' }).click();

            await expect.poll(() => filter.build()).toEqual({ $not: { registrations: { $elemMatch: { groupId: { $in: ['welpen'] } } } } });
            await expect.element(page.getByRole('button', { name: 'Heeft geen', exact: true })).toBeVisible();
            // The choice closes the menu
            await expect.poll(() => document.querySelector('.st-menu')).toBeNull();
            await expect.element(page.getByRole('button', { name: 'Heeft geen', exact: true })).toHaveAttribute('aria-expanded', 'false');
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

            // A condition has the same click zones as the pills of the table
            const operator = condition.getByRole('button', { name: 'is', exact: true });
            await operator.click();
            await expect.element(operator).toHaveAttribute('aria-expanded', 'true');
            await page.getByRole('option', { name: 'is niet', exact: true }).click();
            await expect.poll(() => filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { registrations: { $elemMatch: { $not: { groupId: { $in: ['welpen'] } } } } }] });
            await expect.element(condition.getByRole('button', { name: 'is niet', exact: true })).toHaveAttribute('aria-expanded', 'false');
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

        function barPillTexts() {
            return [...document.querySelectorAll('[data-testid="filter-pill"]')].map(pill => [...pill.querySelectorAll('.text')].map(part => part.textContent!.replace(/\s+/g, ' ').trim()));
        }

        test('opens a filter group in a popover, and keeps it as one pill once it is switched to “en” and closed', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ age: { $gte: 7 } }, { $or: [{ groupId: { $in: ['givers'] } }, { status: { $in: ['paid'] } }] }] });
            renderInApp(filter);
            expect(barPillTexts()).toEqual([['Leeftijd', '≥', '7'], ['of', 'Leeftijdsgroep is Givers of Status is Betaald']]);

            await page.getByRole('button', { name: 'Leeftijdsgroep is Givers of Status is Betaald' }).click();
            await expect.element(page.getByTestId('condition-pill').nth(1)).toHaveTextContent(/Status\s*is\s*Betaald/);
            const mode = page.getByRole('combobox', { name: 'Combineer de voorwaarden met' });
            await expect.element(mode).toHaveValue('or');

            await mode.selectOptions('and');
            await userEvent.keyboard('{Escape}');

            await expect.poll(() => document.querySelectorAll('.positionable-sheet').length).toBe(0);
            expect(barPillTexts()).toEqual([['Leeftijd', '≥', '7'], ['en', 'Leeftijdsgroep is Givers en Status is Betaald']]);
            expect(filter.build()).toEqual({ $and: [{ age: { $gte: 7 } }, { $and: [{ groupId: { $in: ['givers'] } }, { status: { $in: ['paid'] } }] }] });
        });

        test('keeps a filter group with one condition once its popover closes', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ age: { $gte: 7 } }, { $or: [{ groupId: { $in: ['givers'] } }, { status: { $in: ['paid'] } }] }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Leeftijdsgroep is Givers of Status is Betaald' }).click();
            await page.getByTestId('condition-pill').nth(1).getByRole('button', { name: 'Status verwijderen' }).click();
            await userEvent.keyboard('{Escape}');

            await expect.poll(() => document.querySelectorAll('.positionable-sheet').length).toBe(0);
            expect(barPillTexts()).toEqual([['Leeftijd', '≥', '7'], ['Leeftijdsgroep is Givers']]);
            expect(filter.filters[1]).toBeInstanceOf(GroupUIFilter);
        });

        test('switches the whole table between “of” and “en” from the filter group pill of a table with “of”', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'Leeftijdsgroep is Givers of Leeftijd > 16' }).click();
            const mode = page.getByRole('combobox', { name: 'Combineer de voorwaarden met' });
            await expect.element(mode).toHaveValue('or');

            await mode.selectOptions('and');

            await expect.poll(barPillTexts).toEqual([['Leeftijdsgroep', 'is', 'Givers'], ['Leeftijd', '>', '16']]);
            expect(filter.build()).toEqual({ $and: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] });

            await mode.selectOptions('or');

            await expect.poll(barPillTexts).toEqual([['of', 'Leeftijdsgroep is Givers of Leeftijd > 16']]);
            expect(filter.build()).toEqual({ $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] });
        });

        test('switches a filter group between “en” and “of” with its operator', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $and: [{ age: { $gte: 7 } }, { $or: [{ groupId: { $in: ['givers'] } }, { status: { $in: ['paid'] } }] }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'of', exact: true }).click();
            await expect.element(page.getByRole('option', { name: 'of', exact: true }), { timeout: 5000 }).toHaveAttribute('aria-checked', 'true');
            await page.getByRole('option', { name: 'en', exact: true }).click();

            // The filter group stays one pill, also with the same en/of as the table
            await expect.poll(barPillTexts).toEqual([['Leeftijd', '≥', '7'], ['en', 'Leeftijdsgroep is Givers en Status is Betaald']]);
        });

        test('switches the whole table to “en” with the operator of its filter group pill', async () => {
            await page.viewport(1000, 800);
            const filter = readFilter({ $or: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] });
            renderInApp(filter);

            await page.getByRole('button', { name: 'of', exact: true }).click();
            await page.getByRole('option', { name: 'en', exact: true }).click();

            await expect.poll(barPillTexts).toEqual([['Leeftijdsgroep', 'is', 'Givers'], ['Leeftijd', '>', '16']]);
            expect(filter.build()).toEqual({ $and: [{ groupId: { $in: ['givers'] } }, { age: { $gt: 16 } }] });
        });
    });
});
