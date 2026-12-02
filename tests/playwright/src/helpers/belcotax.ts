import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BelcotaxDocumentStateService } from '@stamhoofd/backend/services/belcotax/BelcotaxDocumentStateService';
import { BelcotaxBulkApiMock } from '@stamhoofd/backend/services/belcotax/local/BelcotaxBulkApiMock';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { belcotaxRepresentatives, belcotaxWorkerEmail, ssoUserPassword } from '@stamhoofd/cli';
import type { DocumentTemplate, User } from '@stamhoofd/models';
import { Document, DocumentTemplateFactory, Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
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
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import http from 'node:http';
import { WorkerData } from './worker/WorkerData.js';

export async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
}

export async function selectTab(page: Page, tabId: string) {
    await expect(page.locator('[data-testid="tab-button"]:visible').first()).toBeVisible();
    const directTab = page.locator(`[data-testid="tab-button"][data-tab-id="${tabId}"]:visible`).first();
    if (await directTab.count() > 0) {
        await directTab.click();
        return;
    }
    await page.locator('[data-testid="tab-button"][data-tab-id="more"]:visible').first().click();
    await page.locator(`[data-testid="tab-dropdown-item"][data-tab-id="${tabId}"]:visible`).first().click();
}

/**
 * Not through the list, which opens on the current year
 */
export async function openTemplate(page: Page, organization: Organization, template: DocumentTemplate) {
    await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/documenten/${template.id}`);
}

export type BelcotaxRepresentative = (typeof belcotaxRepresentatives)[number];

/**
 * Each worker logs in with its own copy of a representative (see `fodLoginEmail`): Keycloak fails when the
 * same user gives consent from several workers at once
 */
export { belcotaxRepresentatives };

export const belcotaxAddress = Address.create({ street: 'Kerkstraat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium });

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

const organiserAnswers = (representative: BelcotaxRepresentative): Record<string, AnswerValue> => ({
    [FiscalOrganiserField.CompanyName]: 'Jeugdhuis De Kelder vzw',
    [FiscalOrganiserField.CompanyNumber]: representative.companyNumber,
    [FiscalOrganiserField.CompanyAddress]: belcotaxAddress,
    [FiscalOrganiserField.ContactFirstName]: 'Els',
    [FiscalOrganiserField.ContactLastName]: 'Wouters',
    [FiscalOrganiserField.Phone]: '0470 12 34 56',
    [FiscalOrganiserField.Email]: 'els@dekelder.be',
    'certification.type': RecordChoice.create({ id: 'authorities' }),
    'certification.name': 'Stad Gent',
    'certification.companyNumber': '0207451227',
    'certification.address': belcotaxAddress,
});

/**
 * A complete certificate: 75 euro for a camp of 5 days in 2026
 */
const documentAnswers: Record<string, AnswerValue> = {
    'debtor.firstName': 'An',
    'debtor.lastName': 'Claes',
    'debtor.nationalRegisterNumber': '85.07.30-033.28',
    'debtor.address': belcotaxAddress,
    'member.firstName': 'Noah',
    'member.lastName': 'Claes',
    'member.nationalRegisterNumber': '18.05.05-123.72',
    'member.birthDay': new Date(2018, 4, 5),
    'member.address': belcotaxAddress,
    'registration.startDate': new Date(2026, 6, 1),
    'registration.endDate': new Date(2026, 6, 5),
    'registration.price': 75_0000,
};

function formatCompanyNumber(companyNumber: string) {
    return `${companyNumber.slice(0, 4)}.${companyNumber.slice(4, 7)}.${companyNumber.slice(7)}`;
}

/**
 * An organization with the Belcotax feature, whose company is the one of this legal representative in the Belcotax
 * realm, and a full administrator
 */
export async function createBelcotaxOrganization(representative: BelcotaxRepresentative = belcotaxRepresentatives[0]) {
    const created = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
    await STPackageService.updateOrganizationPackages(created.id);
    const organization = (await Organization.getByID(created.id))!;
    organization.meta.companies = [
        Company.create({ name: 'Jeugdhuis De Kelder vzw', companyNumber: formatCompanyNumber(representative.companyNumber), address: belcotaxAddress }),
    ];
    organization.privateMeta.featureFlags = [BelcotaxFeatureFlag];
    await organization.save();

    const admin = await new UserFactory({
        organization,
        email: `belcotax-${Math.random().toString(36).slice(2)}@example.com`,
        permissions: Permissions.create({ level: PermissionLevel.Full }),
    }).create();

    return { organization, admin };
}

/**
 * A published fiscal template for 2026 with a complete organiser
 */
export async function createFiscalTemplate(organization: Organization, { updatesEnabled = false, representative = belcotaxRepresentatives[0] }: { updatesEnabled?: boolean; representative?: BelcotaxRepresentative } = {}) {
    const template = await new DocumentTemplateFactory({
        organizationId: organization.id,
        type: 'fiscal',
        groups: [],
        year: 2026,
        updatesEnabled,
        status: DocumentStatus.Published,
    }).create();
    template.settings.name = 'Fiscaal attest kamp 2026';
    template.settings.fieldAnswers = answers(organiserAnswers(representative));
    await template.save();
    return template;
}

export async function createFiscalDocument(template: DocumentTemplate, values: Record<string, AnswerValue> = {}) {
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
 * Of the document as it is in the database now. Null when Belcotax has nothing and should have nothing for it.
 */
export async function isBelcotaxUpToDate(document: Document) {
    const reloaded = (await Document.getByID(document.id))!;
    return (await BelcotaxDocumentStateService.getStates([reloaded])).get(reloaded.id)?.upToDate ?? null;
}

/**
 * The API of a worker starts without the local Belcotax environment, so it did not register the mock of the
 * Belcotax API. This serves the same mock on a port of its own.
 */
export async function startBelcotaxApiMock() {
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
 * The copy of a representative in the Belcotax realm that belongs to this worker (see `belcotaxWorkerEmail`)
 */
export function fodLoginEmail(email: string) {
    if (WorkerData.id === undefined) {
        throw new Error('WorkerData.id is not set');
    }
    return belcotaxWorkerEmail(email, WorkerData.id);
}

/**
 * The login of a legal representative at FOD Financiën, played by the Belcotax realm of the e2e SSO server
 */
export async function loginAtFod(page: Page, representative: BelcotaxRepresentative = belcotaxRepresentatives[0]) {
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
