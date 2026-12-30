// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { Organization } from '@stamhoofd/models';
import { appToUri } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { JudicialRecordOrganizationScenario } from '../flows/JudicialRecordOrganizationScenario.js';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { WorkerData } from '../helpers/index.js';

test.describe('Judicial record of an individual organization @judicial-record-organization', () => {
    const storage = new FakeFileStorage();

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        await storage.start();
    });

    test.afterAll(() => storage.stop());

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test('an administrator asks an extract for a function, and the member delivers it', async ({ page, browser }) => {
        test.setTimeout(120_000);
        const scenario = new JudicialRecordOrganizationScenario();
        await scenario.seed({ configured: false });
        await scenario.login(page, scenario.admin);
        const dashboard = `${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${scenario.organization.uri}`;

        await test.step('ask an extract for the function', async () => {
            await page.goto(`${dashboard}/instellingen/beheerders/functies`);
            await page.getByText('Leiding', { exact: true }).click();
            await page.locator('label.st-list-item', { hasText: 'Uittreksel uit het strafregister' }).getByTestId('checkbox').click();
            await page.getByTestId('save-button').filter({ visible: true }).last().click();
            await page.getByTestId('save-button').filter({ visible: true }).last().click();
            await expect.poll(async () => (await Organization.getByID(scenario.organization.id))!.privateMeta.responsibilities[0].judicialRecordMinimumAge).toBe(20);
        });

        await test.step('deliver the extract as the member', async () => {
            const context = await browser.newContext();
            const portal = await context.newPage();
            await scenario.login(portal, scenario.portalUser);
            await scenario.deliver(portal);
            await context.close();
        });
    });
});
