// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { JudicialRecordEmailService } from '@stamhoofd/backend/services/judicial-record/JudicialRecordEmailService';
import { I18n } from '@stamhoofd/backend-i18n/I18n';
import { Organization } from '@stamhoofd/models';
import { appToUri, judicialRecordFeatureFlag } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { JudicialRecordOrganizationScenario, PDF } from '../flows/JudicialRecordOrganizationScenario.js';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { installVirtualAuthenticator } from '../helpers/installVirtualAuthenticator.js';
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

    test('an administrator asks an extract for a function, the member delivers it and the administrator reviews it', async ({ page, browser }) => {
        test.setTimeout(120_000);
        const scenario = new JudicialRecordOrganizationScenario();
        await scenario.seed({ configured: false });
        await scenario.login(page, scenario.admin);
        await installVirtualAuthenticator(page, { hasPrf: true });
        const dashboard = `${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${scenario.organization.uri}`;
        const moreTab = page.locator('[data-testid="tab-button"][data-tab-id="more"]');

        await test.step('turn the feature on as an administrator of the organization', async () => {
            await page.goto(`${dashboard}/instellingen/experimenten`);
            await page.getByTestId('judicial-record-checkbox').click();
            await page.getByTestId('save-button').filter({ visible: true }).last().click();
            await expect.poll(async () => (await Organization.getByID(scenario.organization.id))!.privateMeta.featureFlags).toEqual([judicialRecordFeatureFlag]);
        });

        await test.step('ask an extract for the function', async () => {
            await page.goto(`${dashboard}/instellingen/beheerders/functies`);
            await page.getByText('Leiding', { exact: true }).click();
            await page.getByTestId('judicial-record-add-security-key').click();
            await page.getByTestId('security-key-name').fill('Laptop secretariaat');
            await page.getByTestId('add-security-key-submit').click();
            await expect(page.getByTestId('judicial-record-security-key-notice')).toHaveCount(0);
            await expect(page.locator('label.st-list-item', { hasText: 'Uittreksel uit het strafregister' }).locator('input[type=checkbox]').first()).toBeChecked();
            await page.getByTestId('save-button').filter({ visible: true }).last().click();
            await page.getByTestId('save-button').filter({ visible: true }).last().click();
            await expect.poll(async () => (await Organization.getByID(scenario.organization.id))!.privateMeta.responsibilities[0].judicialRecordMinimumAge).toBe(20);
        });

        await test.step('deliver the extract as the member', async () => {
            const context = await browser.newContext();
            const portal = await context.newPage();
            await scenario.login(portal, scenario.portalUser);
            await scenario.deliver(portal);

            // The link of the email does not start the flow again
            await portal.goto(JudicialRecordEmailService.getUploadUrl(scenario.member.id, scenario.organization, new I18n(Language.Dutch, Country.Belgium)));
            await expect(portal.getByTestId('judicial-record-not-expected')).toContainText('Geüpload op', { timeout: 30_000 });
            await portal.getByTestId('judicial-record-leave').click();
            await expect(portal.getByTestId('members-start-view')).toBeVisible();
            await context.close();

            const [stored] = storage.find('judicial-records/');
            expect(stored.includes(PDF.subarray(0, 40))).toBe(false);
        });

        await test.step('open the extract with the security key and ask for another one', async () => {
            await scenario.addWaitingMember('Jonas');
            await page.goto(`${dashboard}/uittreksels-strafregister`);
            await expect(moreTab).toContainText('2');
            await moreTab.click();
            await expect(page.locator('[data-testid="tab-dropdown-item"][data-tab-id="judicial-records"]')).toContainText('2');
            await page.keyboard.press('Escape');
            await page.getByTestId('judicial-records-review').click();
            await page.getByText('Lotte Peeters').first().click();
            await page.getByTestId('security-key-unlock').click();
            await expect(page.locator('.judicial-record-pdf-preview canvas').first()).toBeVisible();
            await page.getByTestId('judicial-record-outcome-TemporarilyRejected').click();
            await page.locator('textarea').fill('Dit is het verkeerde document.');
            await page.getByTestId('save-button').filter({ visible: true }).last().click();
            await expect.poll(() => storage.find('judicial-records/')).toHaveLength(0);
        });

        await test.step('go on to the next extract, and come back to a list with only what is left', async () => {
            await expect(page.getByTestId('judicial-record-member').getByText('Jonas Janssens')).toBeVisible();
            await expect(page.getByText('De beoordeling van Lotte is opgeslagen.')).toBeVisible();
            await page.locator('.judicial-record-review-view').getByTestId('close-button').click();
            await expect(page.getByText('Jonas Janssens').first()).toBeVisible();
            await expect(page.getByText('Lotte Peeters')).toHaveCount(0);
            await expect(moreTab).toContainText('1');
        });

        await test.step('ask the member again, with the reason', async () => {
            const context = await browser.newContext();
            const portal = await context.newPage();
            await scenario.login(portal, scenario.portalUser);
            await portal.goto(WorkerData.urls.registration(scenario.organization.uri) + '/leden');
            await expect(portal.getByTestId('members-start-view').getByText('Dit is het verkeerde document.')).toBeVisible({ timeout: 30_000 });
            await context.close();
        });
    });
});
