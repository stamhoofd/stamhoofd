import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { reactive } from 'vue';
import { openInFilterSheet } from '../../tests/helpers/openFilterSheet';
import { openInBottomSheet } from '../../tests/helpers/openInBottomSheet';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
import UIFilterGroupSheetView from './UIFilterGroupSheetView.vue';

const municipality = new StringFilterBuilder({ key: 'city', name: 'Gemeente', icon: 'location' });
const builder = new GroupUIFilterBuilder({ icon: 'category', builders: [municipality] });

function readGroup(count: number) {
    return reactive<object>(builder.fromFilter({ $or: Array.from({ length: count }, (_, index) => ({ city: { $contains: `Antwerpen ${index}` } })) })!) as GroupUIFilter;
}

function createView(filter: GroupUIFilter) {
    return new ComponentWithProperties(UIFilterGroupSheetView, { filter, saveHandler: () => {} });
}

const sheets = () => document.querySelectorAll('.positionable-sheet');
const conditionPills = () => page.getByRole('group', { name: 'Filtergroep' }).getByTestId('condition-pill');

/** Opens the conditions of a filter group with “of” in the compact filter sheet. */
async function openGroup(count: number, buttonPosition: 'left' | 'right' = 'left', options: { animations?: boolean } = {}) {
    const filter = readGroup(count);
    await openInFilterSheet(createView(filter), buttonPosition, options);
    await expect.element(page.getByRole('group', { name: 'Filtergroep' })).toBeVisible();
    const menu = document.querySelector('.st-menu') as HTMLElement;
    return { filter, menu, body: menu.querySelector('.body') as HTMLElement };
}

/** Whether the element is in the visible part of the scrolling area of the menu. */
function isInView(element: Element) {
    const bounds = document.querySelector('.st-menu .body')!.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1;
}

test('is as wide as the list of active filters, and scrolls a long group while the header stays in view', async () => {
    const { menu, body } = await openGroup(25);
    await expect.poll(() => menu.getBoundingClientRect().width).toBe(400);

    expect(body.contains(document.querySelector('.st-condition-list'))).toBe(true);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    await expect.element(page.getByRole('heading', { name: 'Filtergroep' })).toBeInViewport();
});

test('grows to the left below a button at the right edge of the window', async () => {
    const { menu } = await openGroup(2, 'right');
    await expect.poll(() => menu.getBoundingClientRect().width).toBe(400);
    expect(menu.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth - 15 + 1);
});

test('shows the new condition and + Filter after adding a condition to a long group', async () => {
    const { filter } = await openGroup(25);

    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('option', { name: 'Gemeente' }).click();
    await page.getByTestId('menu-field').fill('Gent');
    await userEvent.keyboard('{Enter}');

    const pill = page.getByTestId('condition-pill').nth(25);
    await expect.element(pill).toHaveTextContent(/Gemeente\s*bevat\s*Gent/);
    expect(filter.filters).toHaveLength(26);
    const add = page.getByRole('button', { name: 'Filter', exact: true });
    await expect.element(add).toHaveFocus();
    await expect.poll(() => isInView(add.element())).toBe(true);
    expect(isInView(pill.element())).toBe(true);
});

test('+ Filter opens the filters in a second sheet on top of the group, which closes after Toepassen', async () => {
    // With the animations of the app: the filters are still in the page while they animate out
    const { filter, menu } = await openGroup(2, 'left', { animations: true });
    const add = page.getByRole('button', { name: 'Filter', exact: true });

    await add.click();
    await expect.poll(() => sheets().length).toBe(2);
    const filterSheet = page.elementLocator(sheets()[1]);
    await expect.element(filterSheet.getByRole('combobox', { name: 'Filter op…' })).toHaveFocus();
    // The filter sheet has no back arrow: there is nothing to go back to inside it
    expect(filterSheet.getByRole('button', { name: 'Terug' }).query()).toBeNull();
    // The group stays visible below it
    expect(menu.isConnected).toBe(true);
    await expect.element(conditionPills().nth(1)).toBeVisible();

    await filterSheet.getByRole('option', { name: 'Gemeente' }).click();
    await filterSheet.getByTestId('menu-field').fill('Gent');
    await filterSheet.getByRole('button', { name: 'Toepassen' }).click();

    await expect.poll(() => sheets().length).toBe(1);
    await expect.element(conditionPills().nth(2)).toHaveTextContent(/Gemeente\s*bevat\s*Gent/);
    expect(filter.filters).toHaveLength(3);
    await expect.element(add).toHaveFocus();
});

test('Escape closes the filters on top of the group first, and the focus goes back to + Filter', async () => {
    await openGroup(2, 'left', { animations: true });
    const add = page.getByRole('button', { name: 'Filter', exact: true });

    await add.click();
    await expect.poll(() => sheets().length).toBe(2);
    await expect.element(page.getByRole('combobox', { name: 'Filter op…' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    await expect.poll(() => sheets().length).toBe(1);
    await expect.element(page.getByRole('group', { name: 'Filtergroep' })).toBeVisible();
    await expect.element(add).toHaveFocus();
});

test('on a phone, + Filter slides to the filters in the bottom sheet and comes back to the group after Toepassen', async () => {
    const filter = readGroup(2);
    await openInBottomSheet(() => new ComponentWithProperties(NavigationController, { root: createView(filter) }));
    const add = page.getByRole('button', { name: 'Filter', exact: true });
    await expect.element(add, { timeout: 10_000 }).toHaveFocus();

    await add.click();
    const filters = page.getByRole('listbox', { name: 'Filtergroep' });
    await expect.element(filters, { timeout: 10_000 }).toBeVisible();
    expect(page.getByRole('dialog').all()).toHaveLength(1);
    await expect.element(page.getByRole('button', { name: 'Terug' })).toBeVisible();

    await filters.getByRole('option', { name: 'Gemeente' }).click();
    await page.getByTestId('menu-field').fill('Gent');
    await userEvent.keyboard('{Enter}');

    await expect.element(conditionPills().nth(2), { timeout: 10_000 }).toHaveTextContent(/Gemeente\s*bevat\s*Gent/);
    expect(filter.filters).toHaveLength(3);
    expect(page.getByRole('dialog').all()).toHaveLength(1);
});
