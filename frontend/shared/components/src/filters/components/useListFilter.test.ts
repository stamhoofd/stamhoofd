import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { SimpleError } from '@stamhoofd/common-errors';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import type { Ref } from 'vue';
import { computed, defineComponent, h, reactive, ref } from 'vue';
import TestAppWithModalStackComponent from '../../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../../errors/STErrorsDefault.vue';
import STNavigationBar from '../../navigation/STNavigationBar.vue';
import InfiniteObjectFetcherEnd from '../../tables/InfiniteObjectFetcherEnd.vue';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import type { UIFilter } from '../UIFilter';
import ListFilterPills from './ListFilterPills.vue';
import { useListFilter } from './useListFilter';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups] });
const filterBuilders = [root, ageGroups];

/**
 * An empty list with a filter button, pills and an empty state, like the events overview. Without `defaultFilter`, the
 * filter it starts with is the default filter. With `error`, the fetcher stopped after that error.
 */
async function renderList(width: number, initialFilter: StamhoofdFilter | null = null, { defaultFilter, error = null }: { defaultFilter?: StamhoofdFilter | null; error?: Error | null } = {}) {
    const selectedUIFilter = ref(initialFilter ? root.fromStoredFilter(initialFilter) : null) as Ref<UIFilter | null>;
    const fetcher = reactive({ objects: [], hasMoreObjects: !!error, errorState: error, setReachedEnd: () => {}, reset: vi.fn() });
    const List = defineComponent({
        setup() {
            const { pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders, selectedUIFilter, ...(defaultFilter !== undefined ? { defaultFilter: () => defaultFilter } : {}) });
            return () => h('div', [
                h(STFilterButton, { ref: 'filterButton', active: filterButtonActive.value, onClick: editFilter }),
                h(ListFilterPills, { filter: pillsFilter.value, onAdd: editFilter }),
                h(InfiniteObjectFetcherEnd, { fetcher: fetcher as any, emptyMessage: 'Geen activiteiten gevonden', filterCount: activeFilterCount.value, unknownFilter: hasUnknownFilter.value, onClearFilter: clearFilter }),
            ]);
        },
    });

    await page.viewport(width, 800);
    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(List) },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
            provide: { navigation_bottomSheetSurface: STBottomSheet },
        },
    });
    return { builtFilter: computed(() => selectedUIFilter.value?.build() ?? null), fetcher };
}

/** Escape goes back one view at a time in a sheet. */
async function closeSheets() {
    await expect.poll(async () => {
        await userEvent.keyboard('{Escape}');
        return document.querySelector('.positionable-sheet');
    }).toBeNull();
}

const filterButton = () => page.getByRole('button', { name: 'Filter', exact: true });
const filterDot = () => document.querySelector('[data-testid="filter-active"]');

describe('useListFilter', () => {
    test('on desktop, the filter button opens the compact filter sheet, the new filter shows as a pill, and the empty state clears it', async () => {
        const { builtFilter } = await renderList(1000);
        await expect.element(page.getByText('Geen activiteiten gevonden')).toBeVisible();
        expect(page.getByTestId('filter-pill').elements()).toHaveLength(0);

        await filterButton().click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();
        expect(document.querySelector('.positionable-sheet')).not.toBeNull();
        // The compact sheet, not the list of active filters
        expect(page.getByRole('group', { name: 'Filters', exact: true }).elements()).toHaveLength(0);

        // A tick filters the list right away and adds the pill below the search bar
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await expect.element(page.getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Kapoenen/);
        expect(builtFilter.value).toEqual({ groupId: { $in: ['kapoenen'] } });
        // The pills show the filter, so the filter button has no dot
        expect(filterDot()).toBeNull();
        await expect.element(page.getByText(/Geen resultaten met deze filter(?!s)/)).toBeVisible();

        await closeSheets();

        // + next to the pills opens the compact sheet again
        await page.getByRole('button', { name: 'Filter toevoegen' }).click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();
        await closeSheets();

        // The empty state clears the filter
        await page.getByRole('button', { name: 'Filter wissen' }).click();
        await expect.element(page.getByText('Geen activiteiten gevonden')).toBeVisible();
        expect(page.getByTestId('filter-pill').elements()).toHaveLength(0);
        expect(builtFilter.value).toBeNull();
    });

    test('on desktop, the compact filter sheet is 290 px wide', async () => {
        await renderList(1000);
        await filterButton().click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();

        expect(document.querySelector('.st-menu')!.getBoundingClientRect().width).toBe(290);
        await closeSheets();
    });

    test('the empty state does not blame the default filter of a list', async () => {
        await renderList(1000, { groupId: { $in: ['welpen'] } });
        await expect.element(page.getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
        await expect.element(page.getByText('Geen activiteiten gevonden')).toBeVisible();
        expect(page.getByRole('button', { name: /wissen/ }).elements()).toHaveLength(0);
    });

    test('the empty state counts the filters, as the pills do', async () => {
        await renderList(1000, { $and: [{ groupId: { $in: ['welpen'] } }, { groupId: { $in: ['kapoenen'] } }] }, { defaultFilter: null });
        await expect.element(page.getByText('Geen resultaten met deze filters')).toBeVisible();
        expect(page.getByTestId('filter-pill').elements()).toHaveLength(2);
        await page.getByRole('button', { name: 'Filters wissen' }).click();
        await expect.element(page.getByText('Geen activiteiten gevonden')).toBeVisible();
    });

    test('gives the focus to the filter button when the empty state clears the filters with the keyboard', async () => {
        await renderList(1000, { groupId: { $in: ['welpen'] } }, { defaultFilter: null });
        const clear = page.getByRole('button', { name: 'Filter wissen' });
        await expect.element(clear).toBeVisible();
        (clear.element() as HTMLElement).focus();

        await userEvent.keyboard('{Enter}');
        await expect.element(page.getByText('Geen activiteiten gevonden')).toBeVisible();
        await expect.element(filterButton()).toHaveFocus();
    });

    test('an error with a filter it does not know offers to clear the filter instead of trying again', async () => {
        const error = new SimpleError({ code: 'unknown_filter', message: 'Unknown filter unknownField' });
        const { builtFilter, fetcher } = await renderList(1000, { unknownField: { $eq: 'x' } }, { defaultFilter: null, error });
        await expect.element(page.getByText('Niet ondersteunde filter').first()).toBeVisible();
        expect(page.getByRole('button', { name: 'Opnieuw' }).elements()).toHaveLength(0);
        expect(document.querySelector('.spinner-container')).toBeNull();

        await page.getByRole('button', { name: 'Filter wissen' }).click();
        expect(builtFilter.value).toBeNull();
        expect(fetcher.reset).not.toHaveBeenCalled();
    });

    test('an error that refuses a filter, such as on a group the admin cannot read, offers to clear the filter', async () => {
        const error = new SimpleError({ code: 'permission_denied', message: 'You do not have access to this group', human: 'Je hebt geen toegang tot leden uit Kapoenen' });
        const { builtFilter, fetcher } = await renderList(1000, { groupId: { $in: ['kapoenen'] } }, { defaultFilter: null, error });
        await expect.element(page.getByText('Je hebt geen toegang tot leden uit Kapoenen')).toBeVisible();
        expect(page.getByRole('button', { name: 'Opnieuw' }).elements()).toHaveLength(0);

        await page.getByRole('button', { name: 'Filter wissen' }).click();
        expect(builtFilter.value).toBeNull();
        expect(fetcher.reset).not.toHaveBeenCalled();
    });

    test('an error that refuses the list without a filter offers to try again', async () => {
        const error = new SimpleError({ code: 'permission_denied', message: 'No access', human: 'Je hebt geen toegang' });
        await renderList(1000, null, { defaultFilter: null, error });
        await expect.element(page.getByText('Je hebt geen toegang')).toBeVisible();
        expect(page.getByRole('button', { name: /wissen/ }).elements()).toHaveLength(0);
        expect(page.getByRole('button', { name: 'Opnieuw' }).elements()).toHaveLength(1);
    });

    test('an error with known filters offers to try again', async () => {
        const error = new SimpleError({ code: 'internal_error', message: 'Er ging iets mis' });
        const { fetcher } = await renderList(1000, { groupId: { $in: ['welpen'] } }, { defaultFilter: null, error });
        await expect.element(page.getByText('Er ging iets mis')).toBeVisible();
        expect(page.getByRole('button', { name: /wissen/ }).elements()).toHaveLength(0);

        await page.getByRole('button', { name: 'Opnieuw' }).click();
        expect(fetcher.reset).toHaveBeenCalledTimes(1);
    });

    test('on a phone, the filter button shows a dot instead of pills and opens the active filters in a bottom sheet', async () => {
        await renderList(390, { groupId: { $in: ['welpen'] } });
        await expect.element(filterButton()).toBeVisible();
        expect(filterDot()).not.toBeNull();
        expect(document.querySelector('.list-filter-pills')).toBeNull();

        await filterButton().click();
        await expect.element(page.getByRole('group', { name: 'Filters', exact: true }), { timeout: 10_000 }).toBeVisible();
        expect(document.querySelector('.st-bottom-sheet')).not.toBeNull();
        await expect.element(page.getByRole('group', { name: 'Filters', exact: true }).getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
    });

    test('starts the active filters right below the handle on a phone, with Wissen next to the title and the name and value within the pill', async () => {
        await renderList(390);
        await filterButton().click();
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(page.getByRole('group', { name: 'Filters' }), { timeout: 10_000 }).toBeVisible();
        await expect.element(page.getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Kapoenen, Welpen/);

        const sheet = document.querySelector('.st-bottom-sheet .surface')!.getBoundingClientRect();
        const title = document.querySelector('.st-bottom-sheet main h2 > :first-child')!.getBoundingClientRect();
        const clear = page.getByRole('button', { name: 'Wissen', exact: true }).element().getBoundingClientRect();
        const name = document.querySelector<HTMLElement>('.st-bottom-sheet .name-segment .text')!;
        const valueText = document.querySelector<HTMLElement>('.st-bottom-sheet .value-segment .text')!;
        const value = document.querySelector('.st-bottom-sheet .value-segment')!.getBoundingClientRect();
        const remove = document.querySelector('.st-bottom-sheet .remove-segment')!.getBoundingClientRect();

        expect(title.top - sheet.top).toBeLessThan(45);
        expect(Math.abs((clear.top + clear.bottom) / 2 - (title.top + title.bottom) / 2)).toBeLessThan(1);
        // The empty navigation bar above the title does not catch the taps on Wissen
        expect(document.elementFromPoint((clear.left + clear.right) / 2, (clear.top + clear.bottom) / 2)?.closest('button')).toBe(page.getByRole('button', { name: 'Wissen', exact: true }).element());
        // The name and the value share the width of the pill and are cut off with “…” when they do not fit
        expect(name.getBoundingClientRect().width).toBeGreaterThan(4 * 15);
        expect(valueText.getBoundingClientRect().width).toBeGreaterThan(4 * 15);
        expect(valueText.getBoundingClientRect().right).toBeLessThanOrEqual(remove.left);
        expect(getComputedStyle(valueText).textOverflow).toBe('ellipsis');
        expect(value.right).toBe(remove.left);
    });
});
