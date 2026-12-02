// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BelcotaxMockBulks } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMockBulks';
import type { Organization } from '@stamhoofd/models';
import { Document, DocumentTemplate } from '@stamhoofd/models';
import { appToUri, DocumentStatus } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import nock from 'nock';
import { createBelcotaxOrganization, createFiscalDocument, createFiscalTemplate, loginAs, loginAtFod, selectTab, startBelcotaxApiMock } from '../helpers/belcotax.js';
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
        TestUtils.setPermanentEnvironment('BELCOTAX_ENVIRONMENT', 'local');
        TestUtils.setPermanentEnvironment('BELCOTAX_API_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    });

    test.beforeEach(async ({ page }) => {
        BelcotaxMockBulks.reset();
        const created = await createBelcotaxOrganization();
        organization = created.organization;
        const admin = created.admin;
        template = await createFiscalTemplate(organization);

        await loginAs({ page, user: admin });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
    });

    test.afterAll(async () => {
        nock.activate();
        server.close();
        TestUtils.setPermanentEnvironment('BELCOTAX_ENVIRONMENT', undefined);
        TestUtils.setPermanentEnvironment('BELCOTAX_API_URL', undefined);
        await WorkerData.resetDatabase();
    });

    async function openTemplate(page: Page) {
        await selectTab(page, 'documents');
        await page.getByText(template.settings.name).click();
    }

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
        await openTemplate(page);

        const status = page.getByTestId('belcotax-status');
        await expect(status.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor 1 attest');
        await expect(status.getByTestId('belcotax-incomplete')).toContainText('1 attest is onvolledig');
        await connectFromNotice(page);

        await status.getByTestId('belcotax-send-now').click();
        await expect(status.getByTestId('belcotax-result-accepted')).toBeVisible({ timeout: 30_000 });
        await expect(status.getByTestId('belcotax-not-up-to-date')).toHaveCount(0);
        await expect(status.getByTestId('belcotax-incomplete')).toBeVisible();

        expect((await Document.getByID(complete.id))!.isBelcotaxUpToDate).toBe(true);
        expect((await Document.getByID(incomplete.id))!.isBelcotaxUpToDate).toBe(false);
        expect(BelcotaxMockBulks.files).toHaveLength(1);
    });

    test('a refusal of Belcotax is shown on the certificate', async ({ page }) => {
        // The mock refuses a child with this first name
        const document = await createFiscalDocument(template, { 'member.firstName': 'Geweigerd' });
        await openTemplate(page);
        await connectFromNotice(page);

        await page.locator('h2.style-title-list', { hasText: 'Documenten' }).click();
        await page.getByTestId('table-row').first().click();

        const status = page.getByTestId('belcotax-status').last();
        await expect(status.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor dit attest');
        await status.getByTestId('belcotax-send-now').click();

        await expect(status.getByTestId('belcotax-result-rejected')).toContainText('Belcotax weigerde de zending', { timeout: 30_000 });
        await expect(status.getByTestId('belcotax-not-up-to-date')).toBeVisible();
        expect((await Document.getByID(document.id))!.isBelcotaxUpToDate).toBe(false);
    });

    test('publishing a draft asks to connect first', async ({ page }) => {
        template.status = DocumentStatus.Draft;
        await template.save();
        await createFiscalDocument(template);
        await openTemplate(page);

        async function publish() {
            await page.getByText('Document publiceren').click();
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
        await expect(page.getByText('Dit document is zichtbaar in het ledenportaal.')).toBeVisible();
        expect((await DocumentTemplate.getByID(template.id))!.status).toBe(DocumentStatus.Published);
    });

    test('nothing is shown without the feature flag', async ({ page }) => {
        organization.privateMeta.featureFlags = [];
        await organization.save();
        await createFiscalDocument(template);
        await page.reload();
        await openTemplate(page);

        await expect(page.locator('main h1.larger', { hasText: template.settings.name })).toBeVisible();
        await expect(page.getByTestId('belcotax-status')).toHaveCount(0);
    });
});
