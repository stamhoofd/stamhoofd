// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BelcotaxDailyService } from '@stamhoofd/backend/services/belcotax/BelcotaxDailyService';
import { BelcotaxMockBulks } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMockBulks';
import type { DocumentTemplate, Organization, User } from '@stamhoofd/models';
import { BelcotaxConnection, BelcotaxSubmission, Document } from '@stamhoofd/models';
import type { RecordPriceAnswer } from '@stamhoofd/structures';
import { appToUri, DocumentStatus, TranslatedString } from '@stamhoofd/structures';
import { BelcotaxSubmissionStatus } from '@stamhoofd/structures/belcotax/BelcotaxSubmission.js';
import { TestUtils } from '@stamhoofd/test-utils';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import nock from 'nock';
import { belcotaxRepresentatives, createBelcotaxOrganization, createFiscalDocument, createFiscalTemplate, loginAs, loginAtFod, selectTab, startBelcotaxApiMock } from '../helpers/belcotax.js';
import { WorkerData } from '../helpers/index.js';

/**
 * The other Belcotax specs give consent with the other representatives; this one only refuses there
 */
const representative = belcotaxRepresentatives[2];

type JsonLine = Record<string, unknown> & { $s?: string; k?: string };

function readLines(file: string): JsonLine[] {
    return file.split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as JsonLine);
}

/**
 * The amount (2060) of the period on the fiche with this key, in euro
 */
function ficheAmount(file: string, key: string) {
    const fiche = readLines(file).find(line => line.$s?.startsWith('urn:f:d:') && line.k === key);
    return (fiche?.['4101'] as Record<string, unknown>[] | undefined)?.[0]?.['2060'];
}

/**
 * A certificate of 2026 that is published and changes by itself, from the connection of the company to the
 * cancellation of a deleted certificate. The nightly run is called directly: its cron only runs at night.
 */
test.describe('The Belcotax lifecycle of a fiscal certificate @belcotax-flow', () => {
    let organization: Organization;
    let admin: User;
    let template: DocumentTemplate;
    let document: Document;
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
        ({ organization, admin } = await createBelcotaxOrganization(representative));
        template = await createFiscalTemplate(organization, { updatesEnabled: true, representative });
        // The factory leaves the fields without a name, the dashboard labels its input with it
        const price = template.privateSettings.templateDefinition.documentFieldCategories.flatMap(c => c.getAllRecords()).find(r => r.id === 'registration.price')!;
        price.name = TranslatedString.create('Prijs');
        await template.save();
        document = await createFiscalDocument(template);
        await loginAs({ page, user: admin });
    });

    test.afterAll(async () => {
        nock.activate();
        server.close();
        TestUtils.setPermanentEnvironment('BELCOTAX_ENVIRONMENT', undefined);
        TestUtils.setPermanentEnvironment('BELCOTAX_API_URL', undefined);
        await WorkerData.resetDatabase();
    });

    const ficheKey = () => `STA-2026-${document.id}`;

    async function openDashboard(page: Page) {
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
    }

    /**
     * Returns how many certificates the API reported as not up to date: without anything pending the dashboard
     * shows nothing, so the status has to be loaded before its absence means anything
     */
    async function openTemplate(page: Page) {
        await openDashboard(page);
        await selectTab(page, 'documents');
        const statusResponse = page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith(`/document-templates/${template.id}/belcotax`));
        await page.getByText(template.settings.name).click();
        await expect(page.locator('main h1.larger', { hasText: template.settings.name })).toBeVisible();
        const response = await statusResponse;
        expect(response.status()).toBe(200);
        return ((await response.json()) as { pendingCount: number }).pendingCount;
    }

    async function openDocument(page: Page) {
        await openTemplate(page);
        await page.locator('h2.style-title-list', { hasText: 'Documenten' }).click();
        await page.getByTestId('table-row').first().click();
    }

    async function documentAction(page: Page, name: string) {
        await page.locator('.document-view .button.icon.more').click();
        await page.getByTestId('context-menu-item-title').and(page.getByText(name, { exact: true })).click();
    }

    async function getSubmissions() {
        return await BelcotaxSubmission.select().where('organizationId', organization.id).orderBy('createdAt').fetch();
    }

    async function countPending() {
        return await Document.select().where('templateId', template.id).andWhere(Document.whereBelcotaxPending()).count();
    }

    test('the nightly run sends a certificate, its change and its cancellation', async ({ page }) => {
        // Every nightly run waits a few seconds for the result of the mock
        test.setTimeout(180_000);
        const templateStatus = page.getByTestId('belcotax-status');

        await test.step('a legal representative connects the company', async () => {
            await openDashboard(page);
            await selectTab(page, 'settings');
            await page.getByTestId('open-belcotax-settings').click();
            const company = page.locator('div.popup.focused').last().getByTestId('belcotax-company');
            await expect(company.getByTestId('belcotax-status')).toHaveText('Niet gekoppeld');

            await company.getByTestId('belcotax-connect').click();
            await loginAtFod(page, representative);
            await expect(company.getByTestId('belcotax-status')).toHaveText('Gekoppeld');

            const connection = await BelcotaxConnection.getFor(organization.id, representative.companyNumber);
            expect(connection?.hasAuthProblem).toBe(false);
        });

        await test.step('the certificate waits for the nightly run', async () => {
            expect((await Document.getByID(document.id))!.isBelcotaxUpToDate).toBe(false);
            expect(await openTemplate(page)).toBe(1);
            await expect(templateStatus.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor 1 attest');
            await expect(templateStatus.getByTestId('belcotax-connection-problem')).toHaveCount(0);
        });

        await test.step('the nightly run sends it', async () => {
            await BelcotaxDailyService.run();

            expect(BelcotaxMockBulks.files).toHaveLength(1);
            expect(ficheAmount(BelcotaxMockBulks.files[0], ficheKey())).toBe(75);
            expect((await getSubmissions()).map(s => s.status)).toEqual([BelcotaxSubmissionStatus.Accepted]);
            expect((await Document.getByID(document.id))!.isBelcotaxUpToDate).toBe(true);

            // Nothing left to tell
            expect(await openTemplate(page)).toBe(0);
            await expect(templateStatus).toHaveCount(0);
            await openDocument(page);
            await expect(page.locator('.document-view')).toContainText(ficheKey());
            await expect(page.locator('.document-view').getByTestId('belcotax-status')).toHaveCount(0);
        });

        await test.step('an administrator changes the price', async () => {
            await documentAction(page, 'Wijzig');
            const popup = page.locator('div.popup', { has: page.locator('h1', { hasText: 'Document bewerken' }) });
            await popup.locator('.st-input-box').filter({ has: page.locator('h4 label', { hasText: /^Prijs$/ }) }).locator('input').fill('80');
            await popup.getByRole('button', { name: 'Opslaan' }).click();
            await expect(popup).toHaveCount(0);

            await expect(page.locator('.document-view').getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor dit attest');
            const changed = (await Document.getByID(document.id))!;
            expect((changed.data.fieldAnswers.get('registration.price') as RecordPriceAnswer).value).toBe(80_0000);
            expect(changed.isBelcotaxUpToDate).toBe(false);

            expect(await openTemplate(page)).toBe(1);
            await expect(templateStatus.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor 1 attest');
        });

        await test.step('the nightly run sends the change', async () => {
            await BelcotaxDailyService.run();

            expect(BelcotaxMockBulks.files).toHaveLength(2);
            expect(ficheAmount(BelcotaxMockBulks.files[1], ficheKey())).toBe(80);
            expect((await getSubmissions()).map(s => s.status)).toEqual([BelcotaxSubmissionStatus.Accepted, BelcotaxSubmissionStatus.Accepted]);
            expect((await Document.getByID(document.id))!.isBelcotaxUpToDate).toBe(true);

            expect(await openTemplate(page)).toBe(0);
            await expect(templateStatus).toHaveCount(0);
        });

        await test.step('an administrator deletes the certificate', async () => {
            await openDocument(page);
            await documentAction(page, 'Verwijderen');
            await page.getByTestId('centered-message').last().getByRole('button', { name: 'Verwijderen' }).click();
            await expect(page.getByText('Document verwijderd')).toBeVisible();

            const deleted = (await Document.getByID(document.id))!;
            expect(deleted.status).toBe(DocumentStatus.Deleted);
            expect(deleted.belcotaxExpectedHash).toBeNull();
            expect(deleted.isBelcotaxUpToDate).toBe(false);

            expect(await openTemplate(page)).toBe(1);
            await expect(templateStatus.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor 1 attest');
        });

        await test.step('the nightly run cancels it', async () => {
            await BelcotaxDailyService.run();

            expect(BelcotaxMockBulks.files).toHaveLength(3);
            expect(readLines(BelcotaxMockBulks.files[2])).toEqual([{ $s: 'urn:f:x:1', k: ficheKey() }]);
            const submissions = await getSubmissions();
            expect(submissions.map(s => s.status)).toEqual([BelcotaxSubmissionStatus.Accepted, BelcotaxSubmissionStatus.Accepted, BelcotaxSubmissionStatus.Accepted]);
            expect(submissions[2].documents.map(d => ({ documentId: d.documentId, hash: d.hash }))).toEqual([{ documentId: document.id, hash: null }]);
            expect((await Document.getByID(document.id))!.belcotaxHash).toBeNull();
            expect(await countPending()).toBe(0);

            expect(await openTemplate(page)).toBe(0);
            await expect(templateStatus).toHaveCount(0);
        });

        await test.step('the next nightly run has nothing to send', async () => {
            await BelcotaxDailyService.run();
            expect(BelcotaxMockBulks.files).toHaveLength(3);
            expect(await getSubmissions()).toHaveLength(3);
        });
    });
});
