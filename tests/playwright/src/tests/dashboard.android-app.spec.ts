// test should always be imported first
import { setup, test } from '../test-fixtures/android.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { Organization } from '@stamhoofd/models';
import { TestUtils } from '@stamhoofd/test-utils';
import { checkKeyboard } from '../helpers/androidKeyboard.js';
import { WorkerData } from '../helpers/index.js';
import { createPhoneDashboard, getAppEnvironment } from '../helpers/phoneDashboard.js';

/**
 * Uses our own app with the real keyboard. The app gets the height of the keyboard in another way than a browser, so the
 * tests of the webshop do not notice when that stops working.
 */
test.describe('Dashboard in the Android app', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('keeps the field and the button above the keyboard', async ({ phone }) => {
        const { organization, email, password } = await createPhoneDashboard();
        await phone.openApp(process.env.PLAYWRIGHT_ANDROID_APP!, await getAppEnvironment());
        const { page } = phone;

        await test.step('Search the organization', async () => {
            const field = page.getByTestId('organization-search-input');
            const result = page.getByTestId('organization-button').first();
            await phone.tap(field);
            await phone.type(organization.name);
            await phone.expectLayout({ field, result }, ({ keyboardTop, elements }) => {
                expect(keyboardTop, 'The keyboard is open').not.toBeNull();
                expect(elements.result.bottom, 'The result is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
            });
            await phone.tap(result);
        });

        let keyboardHeight = 0;

        await test.step('Log in while the keyboard is open', async () => {
            const field = page.getByTestId('password-input');
            const button = page.getByTestId('login-button');
            await phone.tap(page.getByTestId('email-input'));
            await phone.type(email);
            await phone.tap(field);
            await phone.type(password);
            await expect(field).toHaveValue(password);
            const { keyboardTop, pageBottom } = await phone.expectLayout({ field, button }, ({ keyboardTop, elements }) => {
                expect(keyboardTop, 'The keyboard is open').not.toBeNull();
                expect(elements.button.bottom, 'The button is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
                expect(elements.button.covered, 'The button is visible').toBe(false);
                expect(elements.field.covered, 'The field is visible').toBe(false);
            });
            keyboardHeight = pageBottom - keyboardTop!;

            await phone.tap(button);
            await expect(button).toHaveCount(0);
        });

        await test.step('Open a short sheet without a field', async () => {
            await phone.tap(page.getByTestId('tab-button').filter({ hasText: 'Meer' }));
            const lastItem = page.getByTestId('tab-dropdown-item').last();
            await phone.expectLayout({ lastItem }, ({ keyboardTop, pageBottom, elements }) => {
                expect(keyboardTop, 'The keyboard is closed').toBeNull();
                expect(pageBottom - elements.lastItem.bottom, 'The sheet keeps no room for the keyboard').toBeLessThan(keyboardHeight / 2);
            });
            await phone.tap(page.locator('[data-tab-id=audit-logs]'));
        });

        await test.step('Search in a sheet', async () => {
            await phone.tap(page.getByRole('button', { name: 'Filter', exact: true }));
            const sheet = page.getByRole('dialog');
            const field = sheet.getByRole('combobox');
            const option = sheet.getByRole('option').first();
            const before = await phone.expectLayout({ field, option }, ({ keyboardTop }) => {
                expect(keyboardTop, 'The keyboard is closed').toBeNull();
            });

            await phone.tap(field);
            const query = 'filtergroep';
            // With one result, the sheet is so short that it is completely behind the keyboard without room for it
            await phone.type(query);
            await expect(sheet.getByRole('option')).toHaveCount(1);
            await phone.expectLayout({ field, option }, ({ keyboardTop, elements }) => {
                expect(keyboardTop, 'The keyboard is open').not.toBeNull();
                expect(elements.option.bottom, 'The result is above the keyboard').toBeLessThanOrEqual(keyboardTop!);
                expect(elements.field.bottom, 'The field is above the result').toBeLessThanOrEqual(elements.option.top);
                expect(elements.field.covered, 'The field is visible').toBe(false);
            });

            await phone.erase(query.length);
            await phone.closeKeyboard();
            await phone.expectLayout({ field, option }, ({ keyboardTop, elements }) => {
                expect(keyboardTop, 'The keyboard is closed').toBeNull();
                expect(elements, 'The sheet is back at its place').toEqual(before.elements);
            });
            await phone.closeSheet();
            await expect(sheet).toHaveCount(0);
        });

        await test.step('Fill in the last field of a form', async () => {
            await phone.tap(page.getByTestId('tab-button').filter({ hasText: 'Instellingen' }));
            await phone.tap(page.getByText('Algemeen', { exact: true }));
            await phone.tap(page.getByText('Demostraat 12'));
            const form = page.getByTestId('save-view').filter({ hasText: 'Facturatiegegevens bewerken' });
            const field = form.locator('input[type=email]');
            const button = form.getByTestId('save-button');
            await checkKeyboard(phone, { field, button, text: 'facturen@example.com' });
            await phone.tap(button);
            await expect(form).toHaveCount(0);

            await phone.tap(page.getByTestId('save-button'));
            await expect.poll(async () => (await Organization.getByID(organization.id))!.meta.companies[0].administrationEmail).toBe('facturen@example.com');
        });
    });
});
