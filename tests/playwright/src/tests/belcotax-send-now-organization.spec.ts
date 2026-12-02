// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BelcotaxDocumentStateService } from '@stamhoofd/backend/services/belcotax/BelcotaxDocumentStateService';
import { BelcotaxBulkApiMock } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMock';
import { BelcotaxMockBulks, BelcotaxMockOutcome } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMockBulks';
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
import { fodLoginEmail } from '../helpers/belcotax.js';
import { WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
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
    await page.locator('#username').fill(fodLoginEmail(representative.email));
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
    });

    test.afterAll(async () => {
        nock.activate();
        server.close();
        TestUtils.setPermanentEnvironment('BELCOTAX_API_URL', undefined);
        await WorkerData.resetDatabase();
    });

    async function isBelcotaxUpToDate(document: Document) {
        const reloaded = (await Document.getByID(document.id))!;
        return (await BelcotaxDocumentStateService.getStates([reloaded])).get(reloaded.id)?.upToDate ?? null;
    }

    async function openTemplate(page: Page) {
        // Not through the list, which opens on the current year
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/documenten/${template.id}`);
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
        await createDocument(template);
        await createDocument(template, { 'member.firstName': 'Lena', 'member.nationalRegisterNumber': '18.05.05-123.00' });
        await openTemplate(page);
        await connectFromNotice(page);

        // One incomplete certificate opens itself
        const status = page.getByTestId('belcotax-status');
        await status.getByTestId('belcotax-show-incomplete').click();
        await expect(page.locator('.document-view').getByTestId('belcotax-incomplete')).toContainText('Dit attest is onvolledig en kan niet naar Belcotax worden doorgestuurd.');

        // More of them open the documents, filtered on the incomplete ones
        await createDocument(template, { 'member.firstName': 'Mila', 'member.nationalRegisterNumber': '18.05.05-123.00' });
        await createDocument(template, { 'member.firstName': 'Finn', 'member.nationalRegisterNumber': '18.05.05-123.00' });
        await openTemplate(page);
        await expect(status.getByTestId('belcotax-incomplete')).toContainText('3 attesten zijn onvolledig en kunnen niet naar Belcotax worden doorgestuurd.');
        await status.getByTestId('belcotax-show-incomplete').click();
        await expect(page.locator('[data-testid="table-row"]:visible')).toHaveCount(3);
    });

    test('a refusal of Belcotax is shown on the certificate', async ({ page }) => {
        // The mock refuses a child with this first name
        const document = await createDocument(template, { 'member.firstName': 'Geweigerd' });
        await openTemplate(page);
        await connectFromNotice(page);

        await page.locator('h2.style-title-list', { hasText: 'Documenten' }).click();
        await page.getByTestId('table-row').filter({ hasText: 'Gepubliceerd' }).first().click();

        const status = page.getByTestId('belcotax-status').last();
        await expect(status.getByTestId('belcotax-not-up-to-date')).toContainText('Belcotax is nog niet up-to-date voor dit attest');
        await status.getByTestId('belcotax-send-now').click();

        await expect(status.getByTestId('belcotax-refused')).toContainText('Belcotax weigerde dit attest.', { timeout: 30_000 });
        await expect(status.getByTestId('belcotax-not-up-to-date')).toHaveCount(0);

        // Still there after a reload, on the template as well, without promising that it is sent tonight
        await openTemplate(page);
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
        await createDocument(template);
        await openTemplate(page);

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
        await createDocument(template);
        await openTemplate(page);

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
        await openTemplate(page);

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
        await createDocument(template);
        // The API refuses without the flag, so only the missing request shows that the box is off
        const statusRequests: string[] = [];
        page.on('request', (request) => {
            if (new URL(request.url()).pathname.endsWith('/belcotax')) {
                statusRequests.push(request.url());
            }
        });
        await openTemplate(page);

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
        await createDocument(template);
        await openTemplate(page);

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
        await createDocument(template);
        await createDocument(template, { 'member.firstName': 'Lena', 'member.nationalRegisterNumber': wrongNumber });
        await openTemplate(page);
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
