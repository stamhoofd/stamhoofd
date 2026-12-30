// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BelcotaxMockBulks, BelcotaxMockOutcome } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMockBulks';
import type { Organization } from '@stamhoofd/models';
import { Document, DocumentTemplate } from '@stamhoofd/models';
import { DocumentStatus, FiscalOrganiserField } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import nock from 'nock';
import { createBelcotaxOrganization, createFiscalDocument, createFiscalTemplate, isBelcotaxUpToDate, loginAs, loginAtFod, openTemplate, startBelcotaxApiMock } from '../helpers/belcotax.js';
import { WorkerData } from '../helpers/index.js';

test.describe('Sending fiscal certificates to Belcotax now @belcotax-send-now', () => {
    let organization: Organization;
    let template: DocumentTemplate;
    let server: http.Server;

    test.beforeAll(async () => {
        // The API of this worker calls Keycloak itself, nock can't pass those requests through
        nock.restore();
        server = await startBelcotaxApiMock();
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
        TestUtils.setPermanentEnvironment('BELCOTAX_API_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    });

    test.beforeEach(async ({ page }) => {
        BelcotaxMockBulks.reset();
        const created = await createBelcotaxOrganization();
        organization = created.organization;
        const admin = created.admin;
        template = await createFiscalTemplate(organization);

        await loginAs({ page, user: admin });
    });

    test.afterAll(async () => {
        nock.activate();
        server.close();
        TestUtils.setPermanentEnvironment('BELCOTAX_API_URL', undefined);
        await WorkerData.resetDatabase();
    });

    async function connectFromNotice(page: Page) {
        const status = page.getByTestId('belcotax-status');
        await expect(status.getByTestId('belcotax-connection-problem')).toBeVisible();
        await expect(status.getByTestId('belcotax-send-now')).toHaveCount(0);

        await status.getByTestId('belcotax-open-settings').click();
        await page.getByTestId('belcotax-connect').click();
        await loginAtFod(page);
        await expect(page.getByTestId('belcotax-status').getByTestId('belcotax-connection-problem')).toHaveCount(0);
    }

    test('an administrator connects and sends the certificates of a template now', async ({ page }) => {
        const complete = await createFiscalDocument(template);
        const incomplete = await createFiscalDocument(template, { 'member.firstName': 'Lena', 'member.nationalRegisterNumber': '18.05.05-123.00' });
        await openTemplate(page, organization, template);

        const status = page.getByTestId('belcotax-status');
        // Without a connection, nothing else is relevant
        await expect(status.getByTestId('belcotax-connection-problem')).toBeVisible();
        await expect(status.getByTestId('belcotax-not-up-to-date')).toHaveCount(0);
        await expect(status.getByTestId('belcotax-incomplete')).toHaveCount(0);
        await connectFromNotice(page);

        await expect(status.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor 1 attest');
        await expect(status.getByTestId('belcotax-incomplete')).toContainText('1 attest is onvolledig en kan niet naar Belcotax worden doorgestuurd. Vul de ontbrekende gegevens aan.');
        await status.getByTestId('belcotax-send-now').click();
        await expect(page.getByText('Belcotax heeft de attesten aanvaard.')).toBeVisible({ timeout: 30_000 });
        await expect(status.getByTestId('belcotax-not-up-to-date')).toHaveCount(0);
        await expect(status.getByTestId('belcotax-incomplete')).toBeVisible();

        expect(await isBelcotaxUpToDate(complete)).toBe(true);
        expect(await isBelcotaxUpToDate(incomplete)).toBe(false);
        expect(BelcotaxMockBulks.files).toHaveLength(1);
    });

    test('the incomplete certificates open from the notice', async ({ page }) => {
        await createFiscalDocument(template);
        await createFiscalDocument(template, { 'member.firstName': 'Lena', 'member.nationalRegisterNumber': '18.05.05-123.00' });
        await openTemplate(page, organization, template);
        await connectFromNotice(page);

        // One incomplete certificate opens itself
        const status = page.getByTestId('belcotax-status');
        await status.getByTestId('belcotax-show-incomplete').click();
        await expect(page.locator('.document-view').getByTestId('belcotax-incomplete')).toContainText('Dit attest is onvolledig en kan niet naar Belcotax worden doorgestuurd.');

        // More of them open the documents, filtered on the incomplete ones
        await createFiscalDocument(template, { 'member.firstName': 'Mila', 'member.nationalRegisterNumber': '18.05.05-123.00' });
        await createFiscalDocument(template, { 'member.firstName': 'Finn', 'member.nationalRegisterNumber': '18.05.05-123.00' });
        await openTemplate(page, organization, template);
        await expect(status.getByTestId('belcotax-incomplete')).toContainText('3 attesten zijn onvolledig en kunnen niet naar Belcotax worden doorgestuurd.');
        await status.getByTestId('belcotax-show-incomplete').click();
        await expect(page.locator('[data-testid="table-row"]:visible')).toHaveCount(3);
    });

    test('a refusal of Belcotax is shown on the certificate', async ({ page }) => {
        // The mock refuses a child with this first name
        const document = await createFiscalDocument(template, { 'member.firstName': 'Geweigerd' });
        await openTemplate(page, organization, template);
        await connectFromNotice(page);

        await page.locator('h2.style-title-list', { hasText: 'Documenten' }).click();
        await page.getByTestId('table-row').filter({ hasText: 'Gepubliceerd' }).first().click();

        const status = page.getByTestId('belcotax-status').last();
        await expect(status.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor dit attest');
        await status.getByTestId('belcotax-send-now').click();

        await expect(status.getByTestId('belcotax-refused')).toContainText('Belcotax weigerde dit attest.', { timeout: 30_000 });
        await expect(status.getByTestId('belcotax-not-up-to-date')).toHaveCount(0);

        // Still there after a reload, on the template as well, without promising that it is sent tonight
        await openTemplate(page, organization, template);
        await expect(page.getByTestId('belcotax-refused')).toContainText('Belcotax weigerde 1 attest.');
        await expect(page.getByTestId('belcotax-not-up-to-date')).toHaveCount(0);
        await page.getByTestId('belcotax-show-refused').click();
        await expect(page.locator('.document-view').getByTestId('belcotax-refused')).toBeVisible();
        expect(await isBelcotaxUpToDate(document)).toBe(false);

        // Accepted the second time: the notice of the template below the certificate follows
        BelcotaxMockBulks.outcome = BelcotaxMockOutcome.Accepted;
        const documentView = page.locator('.document-view');
        await documentView.getByTestId('belcotax-send-now').click();
        await expect(page.getByText('Belcotax heeft het attest aanvaard.')).toBeVisible({ timeout: 30_000 });
        await documentView.getByTestId('close-button').click();
        await expect(documentView).toHaveCount(0);
        await expect(page.getByTestId('belcotax-refused')).toHaveCount(0);
    });

    test('publishing a draft asks to connect first', async ({ page }) => {
        template.status = DocumentStatus.Draft;
        await template.save();
        await createFiscalDocument(template);
        await openTemplate(page, organization, template);

        async function publish() {
            await page.locator('main').getByRole('button', { name: 'Publiceren' }).click();
            await page.getByTestId('centered-message').last().getByRole('button', { name: 'Publiceren' }).click();
        }

        await publish();
        const dialog = page.getByTestId('centered-message').last();
        await expect(dialog).toContainText('Eerst koppelen met Belcotax');
        await expect(dialog).toContainText('Jeugdhuis De Kelder vzw');
        expect((await DocumentTemplate.getByID(template.id))!.status).toBe(DocumentStatus.Draft);

        await dialog.getByRole('button', { name: 'Nu koppelen' }).click();
        await loginAtFod(page);

        await publish();
        await expect(page.getByText('Zichtbaar in het ledenportaal.')).toBeVisible();
        expect((await DocumentTemplate.getByID(template.id))!.status).toBe(DocumentStatus.Published);
    });

    test('publishing a draft of an unknown company does not offer to connect', async ({ page }) => {
        organization.meta.companies = [];
        await organization.save();
        template.status = DocumentStatus.Draft;
        await template.save();
        await createFiscalDocument(template);
        await openTemplate(page, organization, template);

        await page.locator('main').getByRole('button', { name: 'Publiceren' }).click();
        await page.getByTestId('centered-message').last().getByRole('button', { name: 'Publiceren' }).click();

        const dialog = page.getByTestId('centered-message').last();
        await expect(dialog).toContainText('je organisatie heeft geen onderneming met ondernemingsnummer');
        await expect(dialog.getByRole('button', { name: 'Nu koppelen' })).toHaveCount(0);
        expect((await DocumentTemplate.getByID(template.id))!.status).toBe(DocumentStatus.Draft);
    });

    test('automatic changes are advised for certificates that go to Belcotax', async ({ page }) => {
        template.updatesEnabled = true;
        await template.save();
        await openTemplate(page, organization, template);

        const main = page.locator('main');
        await expect(main.getByText('Laat dit aanstaan')).toContainText('sturen we ze opnieuw naar Belcotax.');
        await expect(main.getByText('Zet dit uit zodra alle documenten volledig zijn.')).toHaveCount(0);

        await main.getByText('Documenten automatisch wijzigen').click();
        const dialog = page.getByTestId('centered-message').last();
        await expect(dialog).toContainText('Wijzigingen aan leden komen dan niet meer in de attesten en in Belcotax.');
        await dialog.getByRole('button', { name: 'Uitzetten' }).click();
        await expect(main.getByText('Laat dit aanstaan')).toHaveCount(0);
    });

    test('nothing is shown without the feature flag', async ({ page }) => {
        organization.privateMeta.featureFlags = [];
        await organization.save();
        // The switch is always there for a template that still changes, whatever the date
        template.updatesEnabled = true;
        await template.save();
        await createFiscalDocument(template);
        // The API refuses without the flag, so only the missing request shows that the box is off
        const statusRequests: string[] = [];
        page.on('request', (request) => {
            if (new URL(request.url()).pathname.endsWith('/belcotax')) {
                statusRequests.push(request.url());
            }
        });
        await openTemplate(page, organization, template);

        await expect(page.locator('main h1.larger', { hasText: template.settings.name })).toBeVisible();
        await expect(page.getByTestId('belcotax-status')).toHaveCount(0);
        await expect(page.locator('main').getByText('zet je dit best uit')).toBeVisible();
        expect(statusRequests).toEqual([]);
    });

    test('a template without contact person shows what is missing instead of sending', async ({ page }) => {
        for (const id of [FiscalOrganiserField.ContactFirstName, FiscalOrganiserField.ContactLastName, FiscalOrganiserField.Email]) {
            template.settings.fieldAnswers.delete(id);
        }
        await template.save();
        await createFiscalDocument(template);
        await openTemplate(page, organization, template);

        const status = page.getByTestId('belcotax-status');
        await expect(status.getByTestId('belcotax-template-incomplete')).toHaveCount(0);
        await connectFromNotice(page);

        const notice = status.getByTestId('belcotax-template-incomplete');
        await expect(notice).toContainText('Geen enkel attest kan naar Belcotax worden doorgestuurd: de instellingen van dit document zijn onvolledig.');
        await expect(notice).toContainText('Vul de voornaam van de contactpersoon voor Belcotax in.');
        await expect(status.getByTestId('belcotax-not-up-to-date')).toHaveCount(0);
        await expect(status.getByTestId('belcotax-send-now')).toHaveCount(0);

        await notice.getByTestId('belcotax-edit-template').click();
        await expect(page.locator('div.popup', { has: page.locator('h1', { hasText: 'Document bewerken' }) })).toBeVisible();
    });

    test('fixing the incomplete certificate opened from the notice updates the notice', async ({ page }) => {
        const wrongNumber = '18.05.05-123.00';
        await createFiscalDocument(template);
        await createFiscalDocument(template, { 'member.firstName': 'Lena', 'member.nationalRegisterNumber': wrongNumber });
        await openTemplate(page, organization, template);
        await connectFromNotice(page);

        const status = page.getByTestId('belcotax-status').first();
        await expect(status.getByTestId('belcotax-incomplete')).toContainText('1 attest is onvolledig');
        await status.getByTestId('belcotax-show-incomplete').click();

        const documentView = page.locator('.document-view');
        await documentView.locator('.button.icon.more').click();
        await page.getByTestId('context-menu-item-title').and(page.getByText('Wijzig', { exact: true })).click();
        const popup = page.locator('div.popup', { has: page.locator('h1', { hasText: 'Document bewerken' }) });
        // The fields of the test template have no name to find them by
        const inputs = popup.locator('input');
        await expect(inputs.first()).toBeVisible();
        for (const input of await inputs.all()) {
            if (await input.inputValue() === wrongNumber) {
                await input.fill('18.05.05-123.72');
            }
        }
        await popup.getByRole('button', { name: 'Opslaan' }).click();
        await expect(popup).toHaveCount(0);
        await documentView.getByTestId('close-button').click();
        await expect(documentView).toHaveCount(0);

        await expect(status.getByTestId('belcotax-incomplete')).toHaveCount(0);
        await expect(status.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor 2 attesten');
    });
});
