import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { Formatter } from '@stamhoofd/utility';
import { TableHelper, waitForAnimationEnd } from '../TableHelper.js';

// The labels of getStringFilterOperators, getNumberFilterOperators and getDateFilterOperators in frontend/shared/components/src/filters
export type StringFilterMode = 'Bevat' | 'Bevat niet' | 'Gelijk aan' | 'Niet gelijk aan' | 'Is leeg' | 'Is niet leeg';
export type NumberFilterMode = 'Gelijk aan (=)' | 'Niet gelijk aan (≠)' | 'Groter dan (>)' | 'Groter dan of gelijk aan (≥)' | 'Kleiner dan (<)' | 'Kleiner dan of gelijk aan (≤)';
export type DateFilterMode = 'Op' | 'Niet op' | 'Na' | 'Voor';

/**
 * The orders table of a webshop, read and driven like a user would.
 */
export class OrdersTable extends TableHelper {
    constructor(page: Page) {
        super(page);
    }

    /**
     * Scrolls through the whole table and returns the text of the cells of every row, in the order of the table.
     * Every row has loaded before it is read, so this also covers loading the next pages.
     */
    async readAllRows(): Promise<string[][]> {
        const table = this.page.getByTestId('table');
        const rows = new Map<number, string[]>();

        // Without results the table shows a message instead of rows
        const emptyMessage = table.locator('.info-box');
        await expect(table.getByTestId('table-row').or(emptyMessage).first()).toBeAttached();
        if (await emptyMessage.isVisible()) {
            return [];
        }

        await this.scrollTo('top');

        for (let step = 0; step < 1000; step++) {
            // Rows that did not load yet show placeholders
            await expect(table.getByTestId('table-row').filter({ visible: true }).locator('.placeholder-skeleton')).toHaveCount(0, { timeout: 30_000 });

            const visible = await table.getByTestId('table-row').filter({ visible: true }).evaluateAll((elements: HTMLElement[]) => {
                return elements.map((element) => {
                    const y = Number(/translateY\((-?[\d.]+)px\)/.exec(element.style.transform)?.[1] ?? '0');
                    const cells = [...element.querySelectorAll(':scope > .prefix-column, :scope > .columns > div')].map(cell => (cell.textContent ?? '').trim());
                    return { y, cells };
                });
            });
            for (const { y, cells } of visible) {
                rows.set(y, cells);
            }

            if (await this.scrollTo('next')) {
                break;
            }
        }

        return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, cells]) => cells);
    }

    /**
     * The customer names of all rows, in the order of the table. Every row must show one of the given names.
     */
    async readNames(names: string[]): Promise<string[]> {
        const known = new Set(names);
        const rows = await this.readAllRows();
        return rows.map((cells) => {
            const name = cells.find(cell => known.has(cell));
            if (name === undefined) {
                throw new Error('Row without a known name: ' + JSON.stringify(cells));
            }
            return name;
        });
    }

    /**
     * The amount of orders in the title, as a number ('12' or '12 van 40' gives 12).
     */
    async readCount(): Promise<number> {
        const text = (await this.getResultCount().textContent()) ?? '';
        return Number(text.trim().split(' ')[0].replace(/\./g, ''));
    }

    /**
     * Waits until the count in the title is final: the count of the current search and filter.
     */
    async expectCount(count: number, total?: number) {
        const formatted = Formatter.integer(count);
        await expect(this.getResultCount()).toHaveText(total === undefined ? formatted : `${formatted} van ${Formatter.integer(total)}`);
    }

    /**
     * Sorts the table on a column in the given direction, through the 'Sorteren' menu.
     */
    async sortOn(columnName: string, direction: 'ASC' | 'DESC') {
        for (let attempt = 0; attempt < 3; attempt++) {
            const column = await this.openSortMenu(columnName);
            const current = await column.locator('.icon.arrow-up-small').count() > 0
                ? 'ASC'
                : (await column.locator('.icon.arrow-down-small').count() > 0 ? 'DESC' : null);

            if (current === direction) {
                await this.page.keyboard.press('Escape');
                await expect(this.page.getByTestId('context-menu-item')).toHaveCount(0);
                return;
            }

            // Selecting the sorted column reverses the direction, another column keeps it
            await column.click();
            await expect(this.page.getByTestId('context-menu-item')).toHaveCount(0);
        }
        throw new Error(`Could not sort on ${columnName} ${direction}`);
    }

    /**
     * Opens the 'Sorteren' submenu of the actions menu and returns the item of the column.
     */
    private async openSortMenu(columnName: string) {
        await this.page.getByTestId('more-button').click();
        const sortAction = this.page.getByTestId('context-menu-item-title').filter({ hasText: exactText('Sorteren') });
        await waitForAnimationEnd(sortAction);

        // The submenu opens next to the menu on hover, or replaces it after a tap on a touch screen
        const column = this.page.getByTestId('context-menu-item').filter({ hasText: exactText(columnName) }).last();
        await sortAction.hover();
        if (!await column.isVisible()) {
            await sortAction.click();
        }
        await waitForAnimationEnd(column);
        return column;
    }

    async addStringFilter(filterName: string, mode: StringFilterMode, value?: string) {
        await this.openFilterEditor(filterName);
        await this.chooseOperator(mode);
        if (value !== undefined) {
            await this.page.getByTestId('menu-field').fill(value);
        }
        await this.applyFilterEditor();
    }

    async addNumberFilter(filterName: string, mode: NumberFilterMode, value: number) {
        await this.openFilterEditor(filterName);
        await this.chooseOperator(mode);
        await this.page.getByRole('textbox', { name: filterName, exact: true }).fill(value.toString());
        await this.applyFilterEditor();
    }

    async addDateFilter(filterName: string, mode: DateFilterMode, date: Date) {
        await this.openFilterEditor(filterName);
        // The day has the focus with the calendar closed (a click opens it over Toepassen), and typing a complete date moves on to the month and the year
        await expect(this.page.getByRole('textbox', { name: 'Dag', exact: true })).toBeFocused();
        await this.page.keyboard.type(String(date.getDate()).padStart(2, '0') + String(date.getMonth() + 1).padStart(2, '0') + String(date.getFullYear()));
        await expect(this.page.getByRole('textbox', { name: 'Jaar', exact: true })).toHaveValue(String(date.getFullYear()));
        await this.chooseOperator(mode);
        await this.applyFilterEditor();
    }

    async addChoiceFilter(filterName: string, choices: string[]) {
        await this.openFilterEditor(filterName);
        // The filter sheet ticks values live, also the bottom sheet on a phone
        const items = this.page.locator('.positionable-sheet').or(this.page.getByRole('dialog')).locator('.st-menu-item');
        for (const choice of choices) {
            await items.filter({ has: this.page.locator('.label').filter({ hasText: exactText(choice) }) }).click();
        }

        // A tap next to the bottom sheet closes it
        const backdrop = this.page.getByTestId('bottom-sheet-backdrop');
        if (await backdrop.isVisible()) {
            await backdrop.click({ position: { x: 20, y: 20 } });
            await expect(this.page.getByRole('dialog')).toHaveCount(0);
            return;
        }

        // Escape goes back to the list of filters, a second Escape closes the sheet
        const sheet = this.page.locator('.positionable-sheet');
        await this.page.keyboard.press('Escape');
        await expect(sheet.getByRole('combobox', { name: 'Filter op…' })).toBeFocused();
        await this.page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
    }

    /**
     * The row of the order of this customer (an exact match on the name column, unlike getRow).
     */
    getOrderRow(name: string) {
        return this.page.getByTestId('table').getByTestId('table-row').filter({
            visible: true,
            has: this.page.locator('.columns > div').filter({ hasText: exactText(name) }),
        });
    }

    /**
     * Selects the orders of these customers, and only those. Each one is searched, because the table only renders
     * the rows near the screen; the search is cleared again afterwards.
     */
    async selectRows(names: string[]) {
        await this.clearSelection();
        for (const name of names) {
            await this.search(name);
            await this.getOrderRow(name).getByTestId('checkbox').click();
        }
        await this.search('');
    }

    /**
     * Searches the order of this customer and checks the text of its row.
     */
    async expectOrderRowText(name: string, text: string) {
        await this.search(name);
        await expect(this.getOrderRow(name)).toContainText(text);
        await this.search('');
    }

    async clearSelection() {
        const checkbox = this.page.getByTestId('table-head').getByTestId('checkbox');
        for (let attempt = 0; attempt < 3; attempt++) {
            const { checked, indeterminate } = await checkbox.locator('input').evaluate((input: HTMLInputElement) => ({ checked: input.checked, indeterminate: input.indeterminate }));
            if (!checked && !indeterminate) {
                return;
            }
            await checkbox.click();
        }
        throw new Error('Could not clear the selection');
    }

    async changeStatus(names: string[], statusName: string) {
        await this.selectRows(names);
        await this.clickActions(['Wijzig status', statusName]);
        if (statusName === 'Geannuleerd') {
            await this.page.getByRole('button', { name: 'Ja, annuleren', exact: true }).click();
        }
    }

    async changeTicketStatus(names: string[], ticketStatusName: 'Gescand' | 'Niet gescand') {
        await this.selectRows(names);
        await this.clickActions(['Wijzig ticketstatus', ticketStatusName]);
    }

    async deleteOrders(names: string[]) {
        await this.selectRows(names);
        await this.clickActions(['Verwijderen']);
        await this.page.locator('label').filter({ hasText: 'Ja, ik begrijp het' }).click();
        await this.page.getByRole('button', { name: 'Verwijderen', exact: true }).click();
    }

    private async openFilterEditor(filterName: string) {
        await this.page.getByTestId('table').locator('button.button.text').filter({ hasText: exactText('Filter') }).click();
        const filter = this.page.getByRole('option', { name: filterName, exact: true });
        // On a phone with active filters, the bottom sheet first shows them, with a button to add a filter
        const addFilter = this.page.getByRole('dialog').getByRole('button', { name: 'Filter', exact: true });
        await expect(filter.or(addFilter).first()).toBeVisible();
        if (!await filter.isVisible()) {
            await addFilter.click();
        }
        await filter.click();
    }

    private async chooseOperator(mode: string) {
        const operator = this.page.getByRole('option', { name: mode, exact: true });
        // A click on the checked operator applies the filter, so only click another one
        if (await operator.getAttribute('aria-checked') !== 'true') {
            await operator.click();
        }
        await expect(operator).toHaveAttribute('aria-checked', 'true');
    }

    private async applyFilterEditor() {
        const apply = this.page.getByRole('button', { name: 'Toepassen' });
        await apply.click();

        // Toepassen closes the compact filter sheet. On a phone it goes back to the active filters in the bottom sheet,
        // which these helpers do not close yet: the text, number and date filters are only added on a desktop.
        await this.page.waitForTimeout(500);
        if (await apply.isVisible()) {
            await apply.click();
        } else {
            await this.page.keyboard.press('Escape');
        }
        await expect(this.page.getByTestId('table').locator('input[name="search"]')).toBeVisible();
    }

    /**
     * Scrolls the element the table grows in. 'next' scrolls one screen down and returns true if the end was already reached.
     */
    private async scrollTo(position: 'top' | 'next'): Promise<boolean> {
        const atEnd = await this.page.getByTestId('table-head').evaluate((head: HTMLElement, position) => {
            const scrollable = ['scroll', 'auto', 'overlay'];
            let element: HTMLElement | null = head;
            while (element) {
                const style = window.getComputedStyle(element);
                if (scrollable.includes(style.overflowY) || scrollable.includes(style.overflow)) {
                    break;
                }
                element = element.parentElement;
            }
            const scroller = element ?? document.scrollingElement as HTMLElement;

            if (position === 'top') {
                scroller.scrollTop = 0;
                return false;
            }
            if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) {
                return true;
            }
            scroller.scrollTop += Math.floor(scroller.clientHeight * 0.8);
            return false;
        }, position);

        // Give the table a frame to render the rows that became visible
        await this.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return atEnd;
    }
}

function exactText(text: string): RegExp {
    return new RegExp('^\\s*' + Formatter.escapeRegex(text) + '\\s*$');
}
