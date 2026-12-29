// test should always be imported first
import { setup, test } from '../test-fixtures/android.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { TestUtils } from '@stamhoofd/test-utils';
import { expectAboveKeyboard, expectFieldAboveKeyboard, openKeyboard } from '../helpers/androidKeyboard.js';
import { WorkerData } from '../helpers/index.js';
import { createPhoneWebshop } from '../helpers/phoneWebshop.js';

/**
 * Places one order on a real Android browser with the real keyboard. A headless browser has no keyboard, so no other test
 * notices when a new version of Chrome or Android puts it over the button of a step or over the field the user types in.
 */
test.describe('Webshop order on Android', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('keeps the field and the button above the keyboard in every step', async ({ phone }) => {
        const { url } = await createPhoneWebshop();
        await phone.openBrowser();
        const { page } = phone;
        await phone.goto(url);

        await test.step('Fill in the last question of a product', async () => {
            await phone.tap(page.getByTestId('product-box').filter({ hasText: 'Teamshirt' }));
            const product = page.getByTestId('cart-item-view');
            const button = product.getByTestId('save-button');
            const field = product.getByLabel('cart-item-view-5');
            await field.evaluate(element => element.scrollIntoView({ block: 'end' }));
            await phone.tap(field);
            // The button of a product is at the end of the form. A hint that scrolls to it may not cover the field.
            await expectFieldAboveKeyboard(phone, field);
            await phone.type(field, 'Emma');
            await expectFieldAboveKeyboard(phone, field);
            await phone.closeKeyboard();
            await phone.tap(button);
            await expect(product).toHaveCount(0);
        });

        await test.step('Go to the checkout', async () => {
            await phone.tap(page.getByTestId('cart-button'));
            await phone.tap(page.getByTestId('cart-checkout-button'));
        });

        await test.step('Fill in the contact details', async () => {
            const step = page.getByTestId('customer-step');
            const button = step.getByTestId('save-button');
            await expect(step).toBeVisible();

            for (const [index, text] of ['Emma', 'Peeters', 'emma@example.com'].entries()) {
                await step.getByLabel(`customer-step-${index}`).fill(text);
            }
            // Closes the keyboard, which also opens for fill()
            await step.getByLabel('customer-step-2').blur();

            // Continue while the keyboard is still open
            const field = step.getByLabel('customer-step-6');
            await openKeyboard(phone, { field, button });
            await phone.type(field, 'Paars');
            await expectAboveKeyboard(phone, { field, button });
            await phone.tap(button);
        });

        await test.step('Pay', async () => {
            const step = page.getByTestId('payment-step');
            const button = step.getByTestId('save-button');
            await expect(step).toBeVisible();
            await phone.expectLayout({ button }, ({ keyboardTop, pageTop, pageBottom, pageScroll, elements }) => {
                expect(keyboardTop, 'The keyboard closed').toBeNull();
                expect(pageScroll, 'The browser moved the page').toBe(0);
                expect(elements.button.top, 'The button is on the page').toBeGreaterThanOrEqual(pageTop);
                expect(elements.button.bottom, 'The button is on the page').toBeLessThanOrEqual(pageBottom);
                expect(elements.button.covered, 'The button is visible').toBe(false);
            });
            await phone.tap(button);
            await expect(page.getByTestId('order-number')).not.toBeEmpty({ timeout: 30_000 });
        });
    });
});
