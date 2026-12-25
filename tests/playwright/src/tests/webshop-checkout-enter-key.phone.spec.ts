// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Organization, OrganizationFactory } from '@stamhoofd/models';
import { PaymentMethod, Product, ProductPrice, RecordCategory, RecordSettings, RecordType, STPackageBundle, TranslatedString, WebshopField, WebshopOrderMode } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { WebshopOrderFlow } from '../flows/WebshopOrderFlow.js';
import { WorkerData } from '../helpers/index.js';
import { selectCountry } from '../helpers/selectCountry.js';
import { TestWebshops } from '../helpers/test-data/TestWebshops.js';

/**
 * On a phone the button of a long checkout step is below the virtual keyboard, so the Enter key of the keyboard has to
 * go through the fields and continue from the last one.
 */
test.describe('Enter key in the webshop checkout on a phone @webshop-checkout-enter-key', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('goes to the next field and continues from the last field of every step', async ({ page }, testInfo) => {
        const created = await new OrganizationFactory({
            name: `EnterKey${WorkerData.id}-${testInfo.project.name}`,
            packages: [STPackageBundle.Webshops],
        }).create();
        // Recalculate meta.packages so the public webshop is not rendered as "closed"
        await STPackageService.updateOrganizationPackages(created.id);
        const organization = (await Organization.getByID(created.id))!;

        const { webshop } = await TestWebshops.create({
            organization,
            name: `Enter key ${WorkerData.id} ${testInfo.project.name}`,
            orderMode: WebshopOrderMode.Bulk,
            paymentMethods: [PaymentMethod.PointOfSale],
            deliveryCountries: [Country.France],
            buildProducts: () => [Product.create({
                name: 'Workshop',
                prices: [ProductPrice.create({ name: 'Standaard', price: 5_00_00 })],
                customFields: [WebshopField.create({ name: 'Naam op badge', required: true })],
            })],
        });
        webshop.meta.recordCategories = [RecordCategory.create({
            name: TranslatedString.create('Extra vragen'),
            records: [
                RecordSettings.create({ name: TranslatedString.create('T-shirtmaat'), inputPlaceholder: TranslatedString.create('bv. M'), type: RecordType.Text }),
                RecordSettings.create({ name: TranslatedString.create('Opmerkingen'), inputPlaceholder: TranslatedString.create('Je opmerkingen'), type: RecordType.Textarea }),
                RecordSettings.create({ name: TranslatedString.create('Vervoer'), inputPlaceholder: TranslatedString.create('bv. fiets'), type: RecordType.Text }),
            ],
        })];
        await webshop.save();

        const flow = new WebshopOrderFlow(page, { orderMode: WebshopOrderMode.Bulk });
        await flow.goto(WorkerData.urls.webshopUri(webshop.uri));
        await flow.typeBulkAmount('Workshop', 2);
        await flow.startBulkOrder();

        // Details of every item
        const firstBadge = flow.detailsItem(0).locator('input');
        const secondBadge = flow.detailsItem(1).locator('input');
        await firstBadge.fill('Sam');
        await page.keyboard.press('Enter');
        await expect(secondBadge).toBeFocused();
        await secondBadge.fill('Noor');
        await page.keyboard.press('Enter');

        // Delivery address: Enter skips the country below the city
        const address = page.getByTestId('address-step');
        await expect(address).toBeVisible();
        await selectCountry(page, address, Country.France);
        await address.locator('input[name="street-address"]').fill('Rue de Test 10');
        await page.keyboard.press('Enter');
        await expect(address.locator('input[name="postal-code"]')).toBeFocused();
        await address.locator('input[name="postal-code"]').fill('75001');
        await page.keyboard.press('Enter');
        await expect(address.locator('input[name="city"]')).toBeFocused();
        await address.locator('input[name="city"]').fill('Paris');
        await page.keyboard.press('Enter');

        // Contact details
        const customer = page.getByTestId('customer-step');
        await expect(customer).toBeVisible();
        await customer.locator('input[name="fname"]').fill('Sam');
        await page.keyboard.press('Enter');
        await expect(customer.locator('input[name="lname"]')).toBeFocused();
        await customer.locator('input[name="lname"]').fill('Peeters');
        await page.keyboard.press('Enter');
        await expect(customer.locator('input[name="email"]')).toBeFocused();
        await customer.locator('input[name="email"]').fill('sam.peeters@test.be');
        await page.keyboard.press('Enter');

        // Questions: Enter still starts a new line in a text area
        const shirt = page.getByPlaceholder('bv. M');
        await expect(shirt).toBeVisible();
        await shirt.fill('L');
        await page.keyboard.press('Enter');
        const remarks = page.getByPlaceholder('Je opmerkingen');
        await expect(remarks).toBeFocused();
        await page.keyboard.type('Eerste lijn');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Tweede lijn');
        await expect(remarks).toHaveValue('Eerste lijn\nTweede lijn');
        await page.getByPlaceholder('bv. fiets').fill('Fiets');
        await page.keyboard.press('Enter');

        await expect(page.getByTestId('payment-step')).toBeVisible();
    });
});
