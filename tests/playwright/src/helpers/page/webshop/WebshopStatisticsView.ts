import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { Formatter } from '@stamhoofd/utility';

export class WebshopStatisticsView {
    constructor(public readonly page: Page) {
    }

    get view(): Locator {
        return this.page.getByTestId('webshop-statistics-view');
    }

    get ordersCount(): Locator {
        return this.view.getByTestId('statistics-orders-count').getByTestId('metric-amount');
    }

    get averageOrderPrice(): Locator {
        return this.view.getByTestId('statistics-orders-average').getByTestId('metric-amount');
    }

    get ticketsCount(): Locator {
        return this.view.getByTestId('statistics-tickets-scanned').getByTestId('metric-description');
    }

    get scannedTicketsCount(): Locator {
        return this.view.getByTestId('statistics-tickets-scanned').getByTestId('metric-amount');
    }

    /**
     * The revenue of the chosen period and filters (everything by default).
     */
    get revenue(): Locator {
        return this.view.getByTestId('graph-value').getByTestId('metric-amount');
    }

    get fetchErrorToast(): Locator {
        return this.page.getByTestId('statistics-fetch-error-toast');
    }

    /** How many are sold, with the unit. */
    getProductAmount(productName: string): Locator {
        return this.view
            .getByTestId('statistics-product-row')
            .filter({ hasText: productName })
            .getByTestId('statistics-product-amount');
    }

    /** The article that everything on the page is about. */
    get articleFilter(): Locator {
        return this.view.getByTestId('filter-pill');
    }

    getProductRow(productName: string): Locator {
        return this.view.getByTestId('statistics-product-row').filter({ hasText: productName });
    }

    async clearArticle() {
        await this.view.getByTestId('statistics-clear').click();
    }

    async choosePeriod(name: string) {
        await this.view.getByRole('button', { name: /^Periode/ }).click();
        await this.page.getByRole('option', { name }).click();
    }

    async chooseDates(start: Date, end: Date) {
        await this.view.getByRole('button', { name: /^Periode/ }).click();
        await this.page.getByRole('option', { name: 'Aangepast' }).or(this.page.getByRole('button', { name: 'Aangepast' })).first().click();
        await this.typeDate('statistics-range-start', start);
        await this.typeDate('statistics-range-end', end);
        await this.page.getByRole('button', { name: 'Toepassen', exact: true }).click();
    }

    private async typeDate(testId: string, date: Date) {
        const input = this.page.getByTestId(testId);
        // Without a click, which opens the calendar over the next field
        await input.getByRole('textbox', { name: 'Dag', exact: true }).focus();
        await this.page.keyboard.type(Formatter.dateIso(date).split('-').reverse().join(''));
        await expect(input.getByRole('textbox', { name: 'Jaar', exact: true })).toHaveValue(Formatter.dateIso(date).split('-')[0]);
    }

    async compareWith(name: string) {
        await this.view.getByRole('button', { name: /^Vergelijken met/ }).click();
        await this.page.getByRole('option', { name }).click();
    }

    async close() {
        await this.view.getByTestId('close-button').click();
        await this.view.waitFor({ state: 'detached' });
    }
}
