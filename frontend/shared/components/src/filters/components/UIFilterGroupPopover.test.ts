import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import TestAppWithModalStackComponent from '../../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../../errors/STErrorsDefault.vue';
import STNavigationBar from '../../navigation/STNavigationBar.vue';
import type { GroupUIFilter } from '../GroupUIFilter';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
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
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups, registration] });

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

async function renderInApp(relation: GroupUIFilter, deleteHandler = () => {}) {
    // Wide enough to show the filter sheet as a popover next to the conditions
    await page.viewport(1000, 800);
    return render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(UIFilterGroupPopover, { filter: relation, deleteHandler }) },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
}

describe('UIFilterGroupPopover', () => {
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

    test('removes a condition right away, and the relation once the popover closes without conditions', async () => {
        const { table, relation } = readTable({ registrations: { $elemMatch: givers2025 } });
        const deleteHandler = vi.fn(() => table.filters.splice(table.filters.indexOf(relation), 1));
        const screen = await renderInApp(relation, deleteHandler);

        await page.getByRole('button', { name: 'Werkjaar verwijderen' }).click();
        await expect.poll(conditionTexts).toEqual([['Leeftijdsgroep', 'is', 'Givers']]);
        expect(table.build()).toEqual({ registrations: { $elemMatch: { groupId: { $in: ['givers'] } } } });

        await page.getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
        await expect.poll(conditionTexts).toEqual([]);
        expect(deleteHandler).not.toHaveBeenCalled();
        // Without conditions, the relation no longer filters the table
        expect(table.build()).toBeNull();

        await screen.unmount();
        expect(deleteHandler).toHaveBeenCalledOnce();
        expect(table.filters).toHaveLength(0);
    });

    test('keeps a relation that still has conditions when the popover closes', async () => {
        const { relation } = readTable({ registrations: { $elemMatch: givers2025 } });
        const deleteHandler = vi.fn();
        const screen = await renderInApp(relation, deleteHandler);
        await expect.poll(conditionTexts).toHaveLength(2);

        await screen.unmount();

        expect(deleteHandler).not.toHaveBeenCalled();
    });

    test('adds a condition with + Filter from the filters of the relation, with the filter group first', async () => {
        const { table, relation } = readTable({ registrations: { $elemMatch: { periodId: { $in: ['2025-2026'] } } } });
        await renderInApp(relation);

        await page.getByRole('button', { name: 'Filter', exact: true }).click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 5000 }).toBeVisible();
        expect([...document.querySelectorAll('.st-menu-section')].map(section => [...section.querySelectorAll('.st-menu-item .label')].map(label => label.textContent!.trim()))).toEqual([
            ['Filtergroep (en/of)'],
            ['Werkjaar', 'Leeftijdsgroep'],
        ]);

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Givers' }).click();

        // The popover behind the filter sheet shows the new condition right away
        await expect.poll(conditionTexts).toEqual([
            ['Werkjaar', 'is', '2025-2026'],
            ['Leeftijdsgroep', 'is', 'Givers'],
        ]);
        expect(table.build()).toEqual({ registrations: { $elemMatch: givers2025 } });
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
});
