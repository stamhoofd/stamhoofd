// test should always be imported first
import { setup, test } from '../test-fixtures/ios.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { Organization } from '@stamhoofd/models';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';
import { createPhoneDashboard, getAppEnvironment } from '../helpers/phoneDashboard.js';

/**
 * Uses our own app with the real keyboard. The steps and checks are in `ios/SafariTests`, this test only makes the
 * organization and checks what the app saved.
 */
test.describe('Dashboard in the iOS app', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('keeps the field and the button above the keyboard', async ({ iPhone }) => {
        const { organization, email, password } = await createPhoneDashboard();
        await iPhone.installApp(process.env.PLAYWRIGHT_IOS_APP!, await getAppEnvironment());
        await iPhone.runTest('DashboardTests/testKeepsTheFieldAndTheButtonAboveTheKeyboard', { ORGANIZATION: organization.name, EMAIL: email, PASSWORD: password });

        expect((await Organization.getByID(organization.id))!.meta.companies[0].administrationEmail).toBe('facturen@example.com');
    });
});
