// test should always be imported first
import { setup, test } from '../test-fixtures/platform.js';
setup();

// other imports
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Organization, Webshop } from '@stamhoofd/models';
import { OrderFactory, OrganizationFactory, RegistrationPeriodFactory } from '@stamhoofd/models';
import { Cart, CartItem, CartItemPrice, OrderData, Permissions, Product, ProductPrice, TranslatedString, UserPermissions } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DashboardPage, WorkerData } from '../helpers/index.js';
import { OrdersTable } from '../helpers/page/webshop/OrdersTable.js';
import { WebshopStatisticsView } from '../helpers/page/webshop/WebshopStatisticsView.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

function daysAgo(days: number) {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

test.describe('Webshop statistics', () => {
    let organization: Organization;
    let webshop: Webshop;
    let otherWebshop: Webshop;

    /** Two articles of € 10 and € 20, and an order with one of each article in the list. */
    async function createWebshop(name: string, products: [string, string], orders: { days: number; articles: number[] }[]) {
        const { webshop } = await TestWebshops.create({
            organization,
            name,
            buildProducts: () => products.map((name, index) => Product.create({ name: TranslatedString.create(name), prices: [ProductPrice.create({ price: (index + 1) * 10_0000 })] })),
        });
        for (const { days, articles } of orders) {
            const items = articles.map((index) => {
                const product = webshop.products[index];
                return CartItem.create({ product, productPrice: product.prices[0], calculatedPrices: [CartItemPrice.create({ price: product.prices[0].price })] });
            });
            const order = await new OrderFactory({ webshop, data: OrderData.create({ cart: Cart.create({ items }) }) }).create();
            order.createdAt = daysAgo(days);
            await order.save();
        }
        return webshop;
    }

    test.beforeAll(async () => {
        organization = await new OrganizationFactory({ name: `Vereniging${WorkerData.id}` }).create();
        const period = await new RegistrationPeriodFactory({ startDate: new Date('2000-01-01'), endDate: new Date('2001-01-01'), organization }).create();
        organization.periodId = period.id;
        await organization.save();

        const user = WorkerData.user;
        user.permissions = UserPermissions.create({ globalPermissions: Permissions.create({ level: PermissionLevel.Full }) });
        await user.save();

        // Names and articles without anything in common, so the page does not compare them by itself
        webshop = await createWebshop('Kaarten', ['Volwassene', 'Drankkaart'], [{ days: 10, articles: [0, 1] }, { days: 0, articles: [0] }]);
        otherWebshop = await createWebshop('Koeken', ['Speculoos', 'Wafels'], [{ days: 40, articles: [1] }]);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    async function openWebshop(page: Page, route: string) {
        const dashboard = new DashboardPage(page);
        await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
        await page.goto(`${dashboard.getOrganizationDashboardUrl(organization.uri)}/webshops/${webshop.id}/${route}`);
    }

    test('chooses an article, own dates and another webshop to compare with', async ({ page }) => {
        const statistics = new WebshopStatisticsView(page);
        await openWebshop(page, 'statistieken');
        await expect(statistics.revenue).toHaveText('€ 40');

        await test.step('only count one article', async () => {
            await statistics.getProductRow('Volwassene').click();
            await expect(statistics.revenue).toHaveText('€ 20');
            await expect(statistics.articleFilter).toContainText('Volwassene');
            await statistics.clearArticle();
            await expect(statistics.revenue).toHaveText('€ 40');
        });

        await test.step('choose own dates, which are still chosen after a reload', async () => {
            await statistics.chooseDates(daysAgo(12), daysAgo(8));
            await expect(statistics.revenue).toHaveText('€ 30');
            await page.reload();
            await expect(statistics.revenue).toHaveText('€ 30');
            await statistics.choosePeriod('Altijd');
            await expect(statistics.revenue).toHaveText('€ 40');
        });

        await test.step('compare with another webshop', async () => {
            await statistics.compareWith(otherWebshop.meta.name.toString());
            await expect(statistics.view.getByRole('tab', { name: 'Omzet' })).toContainText(/€\s40.*100%.*€\s20/);
        });
    });

    test('filters the orders on an article, also after a reload', async ({ page }) => {
        const table = new OrdersTable(page);
        const rows = page.getByTestId('table').getByTestId('table-row').filter({ visible: true });
        await openWebshop(page, 'bestellingen');
        await expect(rows).toHaveCount(2);
        await table.addChoiceFilter('Artikel', ['Drankkaart']);
        await expect(rows).toHaveCount(1);
        await page.reload();
        await expect(rows).toHaveCount(1);
        await expect(page.getByTestId('filter-pill')).toContainText('Drankkaart');
    });
});
