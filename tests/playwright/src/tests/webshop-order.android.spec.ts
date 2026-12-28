// test should always be imported first
import { setup, test } from '../test-fixtures/android.js';
setup();

// other imports
import type { Locator } from '@playwright/test';
import { expect } from '@playwright/test';
import { TestUtils } from '@stamhoofd/test-utils';
import type { AndroidPhone } from '../helpers/AndroidPhone.js';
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
        const { page } = phone;
        const { url } = await createPhoneWebshop();
        await phone.goto(url);

        await test.step('Fill in the last question of a product', async () => {
            await phone.tap(page.getByTestId('product-box').filter({ hasText: 'Teamshirt' }));
            const product = page.getByTestId('cart-item-view');
            const button = product.getByTestId('save-button');
            await checkKeyboard(phone, { field: product.getByLabel('cart-item-view-5'), button, text: 'Emma' });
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
            await phone.type('Paars');
            await expect(field).toHaveValue('Paars');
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

/** Opens the keyboard with a tap on a field that is so low on the screen that the keyboard would cover it. */
async function openKeyboard(phone: AndroidPhone, { field, button }: { field: Locator; button: Locator }) {
    await field.evaluate(element => element.scrollIntoView({ block: 'end' }));
    const before = await phone.expectLayout({ field, button }, ({ keyboardTop }) => {
        expect(keyboardTop, 'The keyboard is closed').toBeNull();
    });

    await phone.tap(field);
    const after = await phone.expectLayout({ field, button }, ({ keyboardTop, pageTop, pageScroll, elements }) => {
        expect(keyboardTop, 'The keyboard is open').not.toBeNull();
        expect(elements.button.bottom, 'The button is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
        expect(elements.field.bottom, 'The field is above the button').toBeLessThanOrEqual(elements.button.top);
        expect(elements.field.top, 'The field is on the page').toBeGreaterThanOrEqual(pageTop);
        expect(elements.field.covered, 'The field is visible').toBe(false);
        expect(elements.button.covered, 'The button is visible').toBe(false);
        expect(pageScroll, 'The browser moved the page').toBe(0);
    });
    expect(before.elements.field.bottom, 'The keyboard opens over the place where the field was, otherwise this tests nothing').toBeGreaterThan(after.keyboardTop!);
    return before;
}

/** Types in a field, and closes the keyboard: everything has to go back to its place. */
async function checkKeyboard(phone: AndroidPhone, { field, button, text }: { field: Locator; button: Locator; text: string }) {
    const before = await openKeyboard(phone, { field, button });
    await phone.type(text);
    await expect(field).toHaveValue(text);

    await phone.closeKeyboard();
    await phone.expectLayout({ button }, ({ keyboardTop, pageScroll, elements }) => {
        expect(keyboardTop, 'The keyboard is closed').toBeNull();
        expect(elements.button, 'The button is back at its place').toEqual(before.elements.button);
        expect(pageScroll, 'The browser moved the page').toBe(0);
    });
}
