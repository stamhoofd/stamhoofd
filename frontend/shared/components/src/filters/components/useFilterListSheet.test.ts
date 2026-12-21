import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import type { Ref } from 'vue';
import { computed, defineComponent, h, ref } from 'vue';
import TestAppWithModalStackComponent from '../../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../../errors/STErrorsDefault.vue';
import STNavigationBar from '../../navigation/STNavigationBar.vue';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import type { UIFilter } from '../UIFilter';
import { useFilterListSheet } from './useFilterListSheet';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const root = new GroupUIFilterBuilder({ icon: 'category', builders: [ageGroups] });

/** A list with only a filter button, like the events overview: the button creates the root filter on its first click. */
async function renderList(width: number) {
    const selectedUIFilter = ref(null) as Ref<UIFilter | null>;
    const List = defineComponent({
        setup() {
            const { presentFilterList } = useFilterListSheet();
            async function editFilter(event: MouseEvent) {
                if (!selectedUIFilter.value) {
                    selectedUIFilter.value = root.create();
                }
                await presentFilterList(event, selectedUIFilter.value);
            }
            return () => h('button', { type: 'button', onClick: editFilter }, 'Filter');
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
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    // Like the watchEffect of a list that fetches with the filter, so a change to the filter must be reactive
    return computed(() => selectedUIFilter.value?.build() ?? null);
}

describe('useFilterListSheet', () => {
    test('opens the active filters below the filter button, where + Filter adds a filter to the list', async () => {
        const builtFilter = await renderList(1000);
        await expect.element(page.getByRole('group', { name: 'Filters' }), { timeout: 10_000 }).toBeVisible();
        expect(document.querySelector('.positionable-sheet')).not.toBeNull();
        expect(document.querySelector('.st-bottom-sheet')).toBeNull();

        await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(page.getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Kapoenen/);
        expect(builtFilter.value).toEqual({ groupId: { $in: ['kapoenen'] } });
        // The list opened without filters: Wissen shows once there is one
        await expect.element(page.getByRole('button', { name: 'Wissen' })).toBeVisible();
    });

    test('below the filter button, a tick applies right away, and Escape comes back to the active filters with the pill', async () => {
        const builtFilter = await renderList(1000);
        await expect.element(page.getByRole('group', { name: 'Filters' }), { timeout: 10_000 }).toBeVisible();

        await page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Filter', exact: true }).click();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await expect.poll(() => builtFilter.value).toEqual({ groupId: { $in: ['welpen'] } });
        expect(page.getByRole('button', { name: 'Toepassen' }).query()).toBeNull();

        await userEvent.keyboard('{Escape}');
        await expect.element(page.getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Welpen/);
        expect(builtFilter.value).toEqual({ groupId: { $in: ['welpen'] } });
    });

    test('opens the list of filters in a bottom sheet on a phone without active filters, and the active filters after going back', async () => {
        const builtFilter = await renderList(390);
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();
        expect(document.querySelector('.st-bottom-sheet')).not.toBeNull();

        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect.element(page.getByRole('group', { name: 'Filters' }), { timeout: 10_000 }).toBeVisible();
        await expect.element(page.getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Kapoenen/);
        expect(builtFilter.value).toEqual({ groupId: { $in: ['kapoenen'] } });
    });

    test('starts the active filters right below the handle on a phone, with Wissen next to the title and the name and value within the pill', async () => {
        await renderList(390);
        await expect.element(page.getByRole('combobox', { name: 'Filter op…' }), { timeout: 10_000 }).toBeVisible();
        await page.getByRole('option', { name: 'Leeftijdsgroep' }).click();
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await page.getByRole('option', { name: 'Welpen' }).click();
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.element(page.getByRole('group', { name: 'Filters' }), { timeout: 10_000 }).toBeVisible();
        await expect.element(page.getByTestId('filter-pill')).toHaveTextContent(/Leeftijdsgroep\s*is\s*Kapoenen, Welpen/);

        const sheet = document.querySelector('.st-bottom-sheet .surface')!.getBoundingClientRect();
        const title = document.querySelector('.st-bottom-sheet main h2 > :first-child')!.getBoundingClientRect();
        const clear = page.getByRole('button', { name: 'Wissen' }).element().getBoundingClientRect();
        const name = document.querySelector<HTMLElement>('.st-bottom-sheet .name-segment .text')!;
        const valueText = document.querySelector<HTMLElement>('.st-bottom-sheet .value-segment .text')!;
        const value = document.querySelector('.st-bottom-sheet .value-segment')!.getBoundingClientRect();
        const remove = document.querySelector('.st-bottom-sheet .remove-segment')!.getBoundingClientRect();

        expect(title.top - sheet.top).toBeLessThan(45);
        expect(Math.abs((clear.top + clear.bottom) / 2 - (title.top + title.bottom) / 2)).toBeLessThan(1);
        // The empty navigation bar above the title does not catch the taps on Wissen
        expect(document.elementFromPoint((clear.left + clear.right) / 2, (clear.top + clear.bottom) / 2)?.closest('button')).toBe(page.getByRole('button', { name: 'Wissen' }).element());
        // The name and the value share the width of the pill and are cut off with “…” when they do not fit
        expect(name.getBoundingClientRect().width).toBeGreaterThan(4 * 15);
        expect(valueText.getBoundingClientRect().width).toBeGreaterThan(4 * 15);
        expect(valueText.getBoundingClientRect().right).toBeLessThanOrEqual(remove.left);
        expect(getComputedStyle(valueText).textOverflow).toBe('ellipsis');
        expect(value.right).toBe(remove.left);
    });
});
