import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import { closeAddFilterSheet } from '../../../tests/helpers/openFilterSheet';
import TestAppWithModalStackComponent from '../../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../../errors/STErrorsDefault.vue';
import STNavigationBar from '../../navigation/STNavigationBar.vue';
import { GroupUIFilter, GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import UIFilterGroupPopover from './UIFilterGroupPopover.vue';

const periods = new MultipleChoiceFilterBuilder({
    name: 'Werkjaar',
    icon: 'date-range',
    options: ['2024-2025', '2025-2026'].map(name => new MultipleChoiceUIFilterOption(name, name)),
    wrapper: { periodId: { $in: FilterWrapperMarker } },
});
const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen', 'Givers'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const registration = new GroupUIFilterBuilder({
    name: 'historische inschrijving',
    icon: 'links',
    builders: [periods, ageGroups],
    wrapper: { registrations: { $elemMatch: FilterWrapperMarker } },
});
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups, periods, registration] });

const conditions2025: StamhoofdFilter[] = [{ periodId: { $in: ['2025-2026'] } }, { groupId: { $in: ['givers'] } }];
const givers2025: StamhoofdFilter = { $and: conditions2025 };

// Reactive like the filter of a table. The popover edits the relation in it.
function readTable(filter: StamhoofdFilter) {
    const table = reactive<object>(root.fromFilter(filter)!) as GroupUIFilter;
    return { table, relation: table.filters.find(f => f.builder === registration) as GroupUIFilter };
}

function conditionTexts() {
    return [...document.querySelectorAll('[data-testid="condition-pill"]')].map(pill => [...pill.querySelectorAll('.text')].map(part => part.textContent!.replace(/\s+/g, ' ').trim()));
}

async function renderInApp(relation: GroupUIFilter, closeHandler = () => {}) {
    // Wide enough to show the filter sheet as a popover next to the conditions
    await page.viewport(1000, 800);
    return render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(UIFilterGroupPopover, { filter: relation, closeHandler }) },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
}

describe('UIFilterGroupPopover', () => {
    test('shows how the conditions combine once a filter group has none left, but not in a relation', async () => {
        const hint = () => page.getByText('Voeg voorwaarden toe die je met en/of combineert');
        const group = reactive<object>(root.andOrGroupBuilder.create()) as GroupUIFilter;
        group.filters = [ageGroups.fromFilter({ groupId: { $in: ['givers'] } })!];
        const screen = await renderInApp(group);
        expect(hint().query()).toBeNull();

        await page.getByTestId('condition-pill').getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
        await expect.element(hint()).toBeVisible();
        await screen.unmount();

        const { relation } = readTable({ registrations: { $elemMatch: { periodId: { $in: ['2025-2026'] } } } });
        await renderInApp(relation);
        await page.getByTestId('condition-pill').getByRole('button', { name: 'Werkjaar verwijderen' }).click();
        await expect.poll(() => document.querySelectorAll('[data-testid="condition-pill"]').length).toBe(0);
        expect(hint().query()).toBeNull();
    });

    test('shows the conditions below each other, with one en/of for the whole group', async () => {
        const { table, relation } = readTable({ $and: [{ groupId: { $in: ['kapoenen'] } }, { registrations: { $elemMatch: givers2025 } }] });
        await renderInApp(relation);

        await expect.poll(conditionTexts, { timeout: 5000 }).toEqual([
            ['Werkjaar', 'is', '2025-2026'],
            ['Leeftijdsgroep', 'is', 'Givers'],
        ]);
        const mode = page.getByRole('combobox', { name: 'Combineer de voorwaarden met' });
        await expect.element(mode).toHaveValue('and');

        await mode.selectOptions('or');

        expect(table.build()).toEqual({
            $and: [
                { groupId: { $in: ['kapoenen'] } },
                { registrations: { $elemMatch: { $or: conditions2025 } } },
            ],
        });
    });

    test('removes a condition right away and calls the close handler once the popover closes', async () => {
        const { table, relation } = readTable({ registrations: { $elemMatch: givers2025 } });
        const closeHandler = vi.fn();
        const screen = await renderInApp(relation, closeHandler);

        await page.getByRole('button', { name: 'Werkjaar verwijderen' }).click();
        await expect.poll(conditionTexts).toEqual([['Leeftijdsgroep', 'is', 'Givers']]);
        expect(table.build()).toEqual({ registrations: { $elemMatch: { groupId: { $in: ['givers'] } } } });

        await page.getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
        await expect.poll(conditionTexts).toEqual([]);
        // Without conditions, the relation no longer filters the table
        expect(table.build()).toBeNull();
        expect(closeHandler).not.toHaveBeenCalled();

        await screen.unmount();
        expect(closeHandler).toHaveBeenCalledOnce();
    });

    test('adds a condition with + Filter from the filters of the relation, with the filter group last', async () => {
        const { table, relation } = readTable({ registrations: { $elemMatch: { periodId: { $in: ['2025-2026'] } } } });
        await renderInApp(relation);

        await page.getByRole('button', { name: 'Filter', exact: true }).click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 5000 }).toBeVisible();
        expect([...document.querySelectorAll('.st-menu-section')].map(section => [...section.querySelectorAll('.st-menu-item .label')].map(label => label.textContent!.trim()))).toEqual([
            ['Werkjaar', 'Leeftijdsgroep', 'Filtergroep (en/of)'],
        ]);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();

        // The popover behind the filter sheet shows the new condition right away
        await expect.poll(conditionTexts).toEqual([
            ['Werkjaar', 'is', '2025-2026'],
            ['Leeftijdsgroep', 'is', 'Givers'],
        ]);
        expect(table.build()).toEqual({ registrations: { $elemMatch: givers2025 } });

        // Escape closes the filters at once, back to the conditions of the relation with the new one, and + Filter gets the focus again
        await userEvent.keyboard('{Escape}');
        await expect.poll(() => document.querySelectorAll('.positionable-sheet').length).toBe(0);
        await expect.poll(conditionTexts).toEqual([
            ['Werkjaar', 'is', '2025-2026'],
            ['Leeftijdsgroep', 'is', 'Givers'],
        ]);
        await expect.element(page.getByRole('button', { name: 'Filter', exact: true })).toHaveFocus();
    });

    test('adds a condition to a group with “of” as one more “of” condition', async () => {
        const { table, relation } = readTable({ registrations: { $elemMatch: { $or: [{ periodId: { $in: ['2025-2026'] } }, { groupId: { $in: ['givers'] } }] } } });
        await renderInApp(relation);

        await page.getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();

        await expect.poll(() => table.build()).toEqual({
            registrations: { $elemMatch: { $or: [{ periodId: { $in: ['2025-2026'] } }, { groupId: { $in: ['givers'] } }, { groupId: { $in: ['kapoenen'] } }] } },
        });
    });

    test('edits a condition in its compact editor', async () => {
        const { table, relation } = readTable({ registrations: { $elemMatch: givers2025 } });
        await renderInApp(relation);

        await page.getByRole('button', { name: 'Givers' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();

        await expect.poll(conditionTexts).toEqual([
            ['Werkjaar', 'is', '2025-2026'],
            ['Leeftijdsgroep', 'is', 'Givers, Welpen'],
        ]);
        expect(table.build()).toEqual({ registrations: { $elemMatch: { $and: [{ periodId: { $in: ['2025-2026'] } }, { groupId: { $in: ['givers', 'welpen'] } }] } } });
    });

    describe('a filter group (en/of)', () => {
        // Leeftijdsgroep is Kapoenen en (Leeftijdsgroep is Givers of (Werkjaar is 2025-2026 en Leeftijdsgroep is Givers))
        function readGroup() {
            const table = reactive<object>(root.fromFilter({
                $and: [
                    { groupId: { $in: ['kapoenen'] } },
                    { $or: [{ groupId: { $in: ['givers'] } }, givers2025] },
                ],
            })!) as GroupUIFilter;
            return { table, group: table.filters[1] as GroupUIFilter };
        }

        test('shows a subgroup as a pill with its conditions and opens it in a second popover', async () => {
            const { table, group } = readGroup();
            await renderInApp(group);

            await expect.poll(conditionTexts).toEqual([
                ['Leeftijdsgroep', 'is', 'Givers'],
                ['en', 'Werkjaar is 2025-2026 en Leeftijdsgroep is Givers'],
            ]);
            const modes = page.getByRole('combobox', { name: 'Combineer de voorwaarden met' });
            await expect.element(modes.nth(0)).toHaveValue('or');

            await page.getByRole('button', { name: 'Werkjaar is 2025-2026 en Leeftijdsgroep is Givers' }).click();

            // The second popover shows the conditions of the subgroup, with its own en/of
            await expect.poll(conditionTexts).toHaveLength(4);
            await expect.element(modes.nth(1)).toHaveValue('and');
            await modes.nth(1).selectOptions('or');

            expect(table.build()).toEqual({
                $and: [
                    { groupId: { $in: ['kapoenen'] } },
                    { $or: [{ groupId: { $in: ['givers'] } }, { $or: conditions2025 }] },
                ],
            });

            // The subgroup stays a group once its popover closes, also with the same en/of as its group
            await userEvent.keyboard('{Escape}');
            await expect.poll(conditionTexts).toEqual([
                ['Leeftijdsgroep', 'is', 'Givers'],
                ['of', 'Werkjaar is 2025-2026 of Leeftijdsgroep is Givers'],
            ]);
            expect(group.filters).toHaveLength(2);
        });

        test('keeps a subgroup with one condition once its popover closes', async () => {
            const { table, group } = readGroup();
            await renderInApp(group);

            await page.getByRole('button', { name: 'Werkjaar is 2025-2026 en Leeftijdsgroep is Givers' }).click();
            await page.getByTestId('condition-pill').nth(2).getByRole('button', { name: 'Werkjaar verwijderen' }).click();
            await userEvent.keyboard('{Escape}');

            // With one condition, the subgroup pill shows no en/of
            await expect.poll(conditionTexts).toEqual([
                ['Leeftijdsgroep', 'is', 'Givers'],
                ['Leeftijdsgroep is Givers'],
            ]);
            expect(group.filters[1]).toBeInstanceOf(GroupUIFilter);
            expect(table.build()).toEqual({
                $and: [
                    { groupId: { $in: ['kapoenen'] } },
                    { $or: [{ groupId: { $in: ['givers'] } }, { groupId: { $in: ['givers'] } }] },
                ],
            });
        });

        test('adds a subgroup with “en” to a group with “of” through + Filter, and shows each condition right away', async () => {
            const { table, group } = readGroup();
            group.filters.splice(1, 1);
            group.filters.push(periods.fromFilter({ periodId: { $in: ['2024-2025'] } })!);
            await renderInApp(group);

            await page.getByRole('button', { name: 'Filter', exact: true }).click();
            await page.getByRole('option', { name: 'Filtergroep (en/of)' }).click();
            // The subgroup slides to its own conditions, where + Filter opens the filters on top of it to add each one
            const subgroup = page.getByRole('group', { name: 'Filtergroep' });
            await expect.element(subgroup, { timeout: 5000 }).toBeVisible();

            await subgroup.getByRole('button', { name: 'Filter', exact: true }).click();
            await page.getByRole('listbox', { name: 'Filter', exact: true }).last().getByRole('option', { name: 'Leeftijdsgroep' }).click();
            await page.getByRole('option', { name: 'Welpen' }).click();
            await closeAddFilterSheet();
            // The new subgroup gets its pill with its first condition
            await expect.poll(conditionTexts).toEqual([
                ['Leeftijdsgroep', 'is', 'Givers'],
                ['Werkjaar', 'is', '2024-2025'],
                ['Leeftijdsgroep is Welpen'],
                ['Leeftijdsgroep', 'is', 'Welpen'],
            ]);

            await subgroup.getByRole('button', { name: 'Filter', exact: true }).click();
            await page.getByRole('listbox', { name: 'Filter', exact: true }).last().getByRole('option', { name: 'Werkjaar' }).click();
            await page.getByRole('option', { name: '2025-2026' }).click();

            await expect.poll(conditionTexts).toEqual([
                ['Leeftijdsgroep', 'is', 'Givers'],
                ['Werkjaar', 'is', '2024-2025'],
                ['en', 'Leeftijdsgroep is Welpen en Werkjaar is 2025-2026'],
                ['Leeftijdsgroep', 'is', 'Welpen'],
                ['Werkjaar', 'is', '2025-2026'],
            ]);
            expect(table.build()).toEqual({
                $and: [
                    { groupId: { $in: ['kapoenen'] } },
                    { $or: [{ groupId: { $in: ['givers'] } }, { periodId: { $in: ['2024-2025'] } }, { $and: [{ groupId: { $in: ['welpen'] } }, { periodId: { $in: ['2025-2026'] } }] }] },
                ],
            });
        });
    });
});
