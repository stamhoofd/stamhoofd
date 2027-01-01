// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Organization, OrganizationFactory, UserFactory, Webshop } from '@stamhoofd/models';
import { Discount, GeneralDiscount, Permissions, Product, ProductPrice, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { DashboardPage, DashboardTab, WorkerData } from '../helpers/index.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

/** Creates a webshop with one product per price, and logs in as an admin of its organization. */
async function createWebshop(page: Page, prices: { name: string; price: ProductPrice }[], discounts: Discount[] = []) {
    const key = `${WorkerData.id}-${Date.now()}`;
    const created = await new OrganizationFactory({ name: `PriceInput${key}`, packages: [STPackageBundle.Webshops] }).create();
    await STPackageService.updateOrganizationPackages(created.id);
    const organization = (await Organization.getByID(created.id))!;
    const { webshop } = await TestWebshops.create({
        organization,
        name: `Prices ${key}`,
        buildProducts: () => prices.map(({ name, price }) => Product.create({ name: TranslatedString.create(name), prices: [price] })),
    });
    webshop.meta.defaultDiscounts = discounts;
    await webshop.save();

    const user = await new UserFactory({ email: `admin-${key}@test.be`, organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
    const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
    await page.addInitScript(({ organizationId, token }) => {
        window.localStorage.setItem('token-' + organizationId, token);
    }, { organizationId: organization.id, token });
    return { organization, webshop };
}

async function openSettings(page: Page, { organization, webshop }: { organization: Organization; webshop: Webshop }, name: string) {
    const dashboard = new DashboardPage(page);
    await dashboard.openOrganizationDashboard({ organizationUri: organization.uri });
    await dashboard.openTab(DashboardTab.Webshops);
    await page.getByTestId('webshop-menu-item').filter({ hasText: webshop.meta.name.toString() }).click();
    await page.getByRole('heading', { name, exact: true }).click();
}

const productList = (page: Page) => page.getByTestId('save-view').filter({ has: page.getByTestId('add-product-button') });

async function openProduct(page: Page, name: string) {
    await productList(page).getByRole('heading', { name, exact: true }).click();
    const view = page.getByTestId('save-view').filter({ has: page.getByRole('heading', { name: `${name} bewerken` }) });
    return { view, input: view.locator('.st-number-input input').first() };
}

async function saveProducts(page: Page, webshop: Webshop) {
    await productList(page).getByTestId('save-button').click();
    await expect(productList(page)).toHaveCount(0, { timeout: 15_000 });
    const saved = (await Webshop.getByID(webshop.id))!;
    return Object.fromEntries(saved.products.map(product => [product.name, product.prices[0].price]));
}

/** Replaces the text of the field with one key press at a time. The field may not change the text or move the caret. */
async function typeKeyByKey(input: Locator, text: string) {
    await input.click();
    await input.press('ControlOrMeta+a');
    for (let length = 1; length <= text.length; length++) {
        await input.press(text[length - 1]);
        const shown = await input.evaluate(async (element: HTMLInputElement) => {
            // Wait until the views that use the price are updated
            await new Promise(resolve => requestAnimationFrame(resolve));
            return { text: element.value, caret: element.selectionStart };
        });
        expect(shown).toEqual({ text: text.slice(0, length), caret: length });
    }
}

test.describe('Price input of a webshop product @price-input', () => {
    test.describe.configure({ timeout: 120_000 });

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.describe('in a browser that writes a decimal comma', () => {
        test.use({ locale: 'nl-BE' });

        test('keeps the typed text until the field loses focus, and stores and shows the price after a reload', async ({ page }) => {
            const cases = [
                { text: '1.25', stored: 1_2500, shown: '1,25' },
                { text: '1.250', stored: 1250_0000, shown: '1250' },
                { text: '1.2500', stored: 1_2500, shown: '1,25' },
                { text: '1.250,50', stored: 1250_5000, shown: '1250,50' },
                { text: '1.250.50', stored: 1250_5000, shown: '1250,50' },
                { text: '1.250.', stored: 1250_0000, shown: '1250' },
                { text: '1.250.0', stored: 1250_0000, shown: '1250' },
                { text: '1.250.000', stored: 1_250_000_0000, shown: '1250000' },
                { text: '1 250', stored: 1250_0000, shown: '1250' },
                { text: '1,25', stored: 1_2500, shown: '1,25' },
                { text: '1250', stored: 1250_0000, shown: '1250' },
            ].map((c, index) => ({ ...c, name: `Product ${index + 1}.` }));
            const shop = await createWebshop(page, cases.map(({ name }) => ({ name, price: ProductPrice.create({ price: 15_0000 }) })));

            await openSettings(page, shop, 'Productaanbod');
            for (const { name, text, shown } of cases) {
                const { view, input } = await openProduct(page, name);
                await typeKeyByKey(input, text);
                await input.blur();
                await expect(input).toHaveValue(shown);
                await view.getByTestId('save-button').click();
                await expect(view).toHaveCount(0);
            }
            expect(await saveProducts(page, shop.webshop)).toEqual(Object.fromEntries(cases.map(c => [c.name, c.stored])));

            await openSettings(page, shop, 'Productaanbod');
            for (const { name, shown } of cases) {
                const { view, input } = await openProduct(page, name);
                await expect(input).toHaveValue(shown);
                await view.getByTestId('close-button').click();
                await expect(view).toHaveCount(0);
            }
        });

        test('the save shortcut stores the corrected price instead of an earlier value', async ({ page }) => {
            const shop = await createWebshop(page, [
                { name: 'Thousands', price: ProductPrice.create({ price: 15_0000 }) },
                { name: 'Empty', price: ProductPrice.create({ price: 15_0000 }) },
                { name: 'Minimum', price: ProductPrice.create({ price: 15_0000, allowCustomPrice: true }) },
            ]);
            await openSettings(page, shop, 'Productaanbod');

            for (const { name, keys } of [
                { name: 'Thousands', keys: ['1', '.', '2', '5', '0'] },
                { name: 'Empty', keys: ['1', '2', 'Backspace', 'Backspace'] },
                // Ends below the minimum of 1 euro
                { name: 'Minimum', keys: ['2', 'Backspace', '0', ',', '5', '0'] },
            ]) {
                const { view, input } = await openProduct(page, name);
                for (const key of ['ControlOrMeta+a', ...keys, 'ControlOrMeta+s']) {
                    await input.press(key);
                }
                await expect(view).toHaveCount(0);
            }

            expect(await saveProducts(page, shop.webshop)).toEqual({ Thousands: 1250_0000, Empty: 0, Minimum: 1_0000 });
        });

        test('the save shortcut shows the error of a percentage above the maximum', async ({ page }) => {
            const shop = await createWebshop(page, [], [Discount.create({ orderDiscount: GeneralDiscount.create({ percentageDiscount: 5_00 }) })]);
            await openSettings(page, shop, 'Kortingen');
            await page.getByTestId('save-view').last().locator('.st-list-item').first().click();

            const view = page.getByTestId('save-view').filter({ has: page.locator('.st-number-input') });
            const input = view.locator('.st-number-input input').last();
            await typeKeyByKey(input, '150');
            await input.press('ControlOrMeta+s');

            await expect(view).toContainText('Het maximum is 100 %');
            await expect(input).toHaveValue('150');
        });
    });

    test.describe('in a browser that writes a decimal point', () => {
        test.use({ locale: 'en-US' });

        test('keeps an existing price when nothing is typed', async ({ page }) => {
            const shop = await createWebshop(page, [{ name: 'Existing', price: ProductPrice.create({ price: 1250_5000 }) }]);
            await openSettings(page, shop, 'Productaanbod');

            const { view, input } = await openProduct(page, 'Existing');
            await expect(input).toHaveValue('1250.50');
            await input.click();
            await input.blur();
            await expect(input).toHaveValue('1250.50');
            await expect(view.getByTestId('save-button')).toBeDisabled();
        });
    });
});
