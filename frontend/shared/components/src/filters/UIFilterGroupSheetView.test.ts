import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { reactive } from 'vue';
import { openInFilterSheet } from '../../tests/helpers/openFilterSheet';
import type { GroupUIFilter } from './GroupUIFilter';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { StringFilterBuilder } from './StringUIFilter';
import UIFilterGroupSheetView from './UIFilterGroupSheetView.vue';

const municipality = new StringFilterBuilder({ key: 'city', name: 'Gemeente', icon: 'location' });
const builder = new GroupUIFilterBuilder({ icon: 'category', builders: [municipality] });

/** Opens the conditions of a filter group with “of” in the compact filter sheet. */
async function openGroup(count: number, buttonPosition: 'left' | 'right' = 'left') {
    const filter = reactive<object>(builder.fromFilter({ $or: Array.from({ length: count }, (_, index) => ({ city: { $contains: `Antwerpen ${index}` } })) })!) as GroupUIFilter;
    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    await openInFilterSheet(new ComponentWithProperties(UIFilterGroupSheetView, { filter, saveHandler: () => {}, appliedHandler: async () => {} }), buttonPosition);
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

test('is as wide as the list of active filters, and scrolls a long group while the header and Toepassen stay in view', async () => {
    const { menu, body } = await openGroup(25);
    await expect.poll(() => menu.getBoundingClientRect().width).toBe(400);

    expect(body.contains(document.querySelector('.st-condition-list'))).toBe(true);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    await expect.element(page.getByRole('heading', { name: 'Filtergroep' })).toBeInViewport();
    await expect.element(page.getByRole('button', { name: 'Toepassen' })).toBeInViewport();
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
    await page.getByRole('button', { name: 'Toepassen' }).click();

    const pill = page.getByTestId('condition-pill').nth(25);
    await expect.element(pill).toHaveTextContent(/Gemeente\s*bevat\s*Gent/);
    expect(filter.filters).toHaveLength(26);
    const add = page.getByRole('button', { name: 'Filter', exact: true });
    await expect.element(add).toHaveFocus();
    await expect.poll(() => isInView(add.element())).toBe(true);
    expect(isInView(pill.element())).toBe(true);
});
