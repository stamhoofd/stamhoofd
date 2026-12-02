// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BelcotaxBulkApiMock } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMock';
import { BelcotaxMockBulks } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMockBulks';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { belcotaxRepresentatives, ssoUserPassword } from '@stamhoofd/cli';
import type { User } from '@stamhoofd/models';
import { Document, DocumentTemplate, DocumentTemplateFactory, Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import {
    Address,
    appToUri,
    Company,
    DocumentData,
    DocumentStatus,
    FiscalOrganiserField,
    Permissions,
    RecordAddressAnswer,
    RecordAnswer,
    RecordChoice,
    RecordChooseOneAnswer,
    RecordDateAnswer,
    RecordPriceAnswer,
    RecordSettings,
    RecordTextAnswer,
    RecordType,
    STPackageBundle,
    Token as TokenStruct,
    Version,
} from '@stamhoofd/structures';
import { BelcotaxFeatureFlag } from '@stamhoofd/structures/belcotax/BelcotaxConnection.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import nock from 'nock';
import { WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
}

async function selectTab(page: Page, tabId: string) {
    await expect(page.locator('[data-testid="tab-button"]:visible').first()).toBeVisible();
    const directTab = page.locator(`[data-testid="tab-button"][data-tab-id="${tabId}"]:visible`).first();
    if (await directTab.count() > 0) {
        await directTab.click();
        return;
    }
    await page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible').first().click();
    await page.locator(`[data-testid="tab-dropdown-item"][data-tab-id="${tabId}"]:visible`).first().click();
}

const [representative] = belcotaxRepresentatives;

const address = Address.create({ street: 'Kerkstraat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium });

type AnswerValue = string | Date | number | Address | RecordChoice;

function answers(values: Record<string, AnswerValue>): Map<string, RecordAnswer> {
    const map = new Map<string, RecordAnswer>();
    for (const [id, value] of Object.entries(values)) {
        if (value instanceof Address) {
            map.set(id, RecordAddressAnswer.create({ settings: RecordSettings.create({ id, type: RecordType.Address }), address: value }));
        } else if (value instanceof Date) {
            map.set(id, RecordDateAnswer.create({ settings: RecordSettings.create({ id, type: RecordType.Date }), dateValue: value }));
        } else if (value instanceof RecordChoice) {
            map.set(id, RecordChooseOneAnswer.create({ settings: RecordSettings.create({ id, type: RecordType.ChooseOne }), selectedChoice: value }));
        } else if (typeof value === 'number') {
            map.set(id, RecordPriceAnswer.create({ settings: RecordSettings.create({ id, type: RecordType.Price }), value }));
        } else {
            map.set(id, RecordTextAnswer.create({ settings: RecordSettings.create({ id, type: RecordType.Text }), value }));
        }
    }
    return map;
}

const organiserAnswers: Record<string, AnswerValue> = {
    [FiscalOrganiserField.CompanyName]: 'Jeugdhuis De Kelder vzw',
    [FiscalOrganiserField.CompanyNumber]: representative.companyNumber,
    [FiscalOrganiserField.CompanyAddress]: address,
    [FiscalOrganiserField.ContactFirstName]: 'Els',
    [FiscalOrganiserField.ContactLastName]: 'Wouters',
    [FiscalOrganiserField.Phone]: '0470 12 34 56',
    [FiscalOrganiserField.Email]: 'els@dekelder.be',
    'certification.type': RecordChoice.create({ id: 'authorities' }),
    'certification.name': 'Stad Gent',
    'certification.companyNumber': '0207451227',
    'certification.address': address,
};

const documentAnswers: Record<string, AnswerValue> = {
    'debtor.firstName': 'An',
    'debtor.lastName': 'Claes',
    'debtor.nationalRegisterNumber': '85.07.30-033.28',
    'debtor.address': address,
    'member.firstName': 'Noah',
    'member.lastName': 'Claes',
    'member.nationalRegisterNumber': '18.05.05-123.72',
    'member.birthDay': new Date(2018, 4, 5),
    'member.address': address,
    'registration.startDate': new Date(2026, 6, 1),
    'registration.endDate': new Date(2026, 6, 5),
    'registration.price': 75_0000,
};

async function createTemplate(organization: Organization) {
    const template = await new DocumentTemplateFactory({
        organizationId: organization.id,
        type: 'fiscal',
        groups: [],
        year: 2026,
        updatesEnabled: false,
        status: DocumentStatus.Published,
    }).create();
    template.settings.name = 'Fiscaal attest kamp 2026';
    template.settings.fieldAnswers = answers(organiserAnswers);
    await template.save();
    return template;
}

async function createDocument(template: DocumentTemplate, values: Record<string, AnswerValue> = {}) {
    const empty = template.privateSettings.templateDefinition.documentFieldCategories
        .flatMap(c => c.getAllRecords())
        .map(settings => [settings.id, RecordAnswer.createDefaultAnswer(settings)] as const);

    const document = new Document();
    document.organizationId = template.organizationId;
    document.templateId = template.id;
    document.data = DocumentData.create({
        name: 'Fiscaal attest 2026',
        fieldAnswers: new Map([...empty, ...template.settings.fieldAnswers, ...answers({ ...documentAnswers, ...values })]),
    });
    document.status = template.areAnswersComplete(document.data.fieldAnswers) ? template.status : DocumentStatus.MissingData;
    await document.save();
    return document;
}

/**
 * The API of this worker started without the local Belcotax environment, so it did not register the mock of the
 * Belcotax API. This serves the same mock on a port of its own.
 */
async function startBelcotaxApiMock() {
    const server = http.createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
            BelcotaxBulkApiMock.handle(request.method ?? 'GET', (request.url ?? '').split('?')[0], request.headers.authorization, {
                body: Buffer.concat(chunks).toString('utf8'),
                contentType: request.headers['content-type'],
            }).then(([status, json]) => {
                response.writeHead(status, { 'content-type': 'application/json' });
                response.end(JSON.stringify(json));
            }).catch((e: unknown) => {
                response.writeHead(500);
                response.end(String(e));
            });
        });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return server;
}

/**
 * The login of a legal representative at FOD Financiën, played by the Belcotax realm of the e2e SSO server
 */
async function loginAtFod(page: Page) {
    await page.locator('#username').fill(representative.email);
    await page.locator('#password').fill(ssoUserPassword);
    await page.locator('#kc-login').click();

    const consentScreen = page.getByText('Fiscale fiches indienen bij Belcotax-on-web');
    const back = page.getByText('De koppeling met Belcotax is gelukt');
    await expect(consentScreen.or(back).first()).toBeVisible({ timeout: 15_000 });
    if (await consentScreen.isVisible()) {
        await page.locator('#kc-login').click();
    }
    await expect(back).toBeVisible({ timeout: 15_000 });
}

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
        const created = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(created.id);
        organization = (await Organization.getByID(created.id))!;
        organization.meta.companies = [
            Company.create({ name: 'Jeugdhuis De Kelder vzw', companyNumber: '0662.348.959', address }),
        ];
        organization.privateMeta.featureFlags = [BelcotaxFeatureFlag];
        await organization.save();
        template = await createTemplate(organization);

        const admin = await new UserFactory({
            organization,
            email: `belcotax-${Math.random().toString(36).slice(2)}@example.com`,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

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
        const complete = await createDocument(template);
        const incomplete = await createDocument(template, { 'member.firstName': 'Lena', 'member.nationalRegisterNumber': '18.05.05-123.00' });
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
        const document = await createDocument(template, { 'member.firstName': 'Geweigerd' });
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
        await createDocument(template);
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
        await createDocument(template);
        await page.reload();
        await openTemplate(page);

        await expect(page.locator('main h1.larger', { hasText: template.settings.name })).toBeVisible();
        await expect(page.getByTestId('belcotax-status')).toHaveCount(0);
    });
});
