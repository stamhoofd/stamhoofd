// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/services/STPackageService';
import type { Group, Organization } from '@stamhoofd/models';
import { BalanceItemFactory, Document, DocumentTemplate, DocumentTemplateFactory, GroupFactory, MemberFactory, OrganizationFactory, RegistrationFactory, UserFactory } from '@stamhoofd/models';
import { Address, appToUri, BalanceItemType, Company, DocumentStatus, File, FiscalOrganiser, FiscalOrganiserField, Image, Permissions, RecordAddressAnswer, RecordCategory, RecordChoice, RecordChooseOneAnswer, RecordImageAnswer, RecordSettings, RecordTextAnswer, RecordType, Resolution, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

const address = Address.create({ street: 'Kerkstraat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium });
const companyNumber = '0123456749';

async function createOrganization() {
    const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
    await STPackageService.updateOrganizationPackages(organization.id);
    await organization.refresh();
    organization.meta.companies = [Company.create({ name: 'Scouts Gent vzw', companyNumber, address })];
    // Without it, the year of a new fiscal certificate depends on the current date
    organization.privateMeta.featureFlags = ['fiscal-document-always'];
    await organization.save();
    return organization;
}

async function openDocuments(page: Page, organization: Organization, path = '') {
    const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
    const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
    await page.addInitScript(({ key, token }) => window.localStorage.setItem(key, token), { key: 'token-' + organization.id, token });
    await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/documenten${path}`);
}

async function createDraft(organization: Organization, { groups = [], year = 2026 }: { groups?: Group[]; year?: number } = {}) {
    const template = await new DocumentTemplateFactory({ groups, organizationId: organization.id, type: 'fiscal', year, status: DocumentStatus.Draft }).createWithoutSave();
    const answers = template.settings.fieldAnswers;
    for (const [id, value] of [[FiscalOrganiserField.CompanyName, 'Scouts Gent vzw'], [FiscalOrganiserField.CompanyNumber, companyNumber], ['signature.name', 'Els Wouters'], ['signature.capacity', 'Voorzitter'], [FiscalOrganiserField.ContactFirstName, 'Els'], [FiscalOrganiserField.ContactLastName, 'Wouters'], [FiscalOrganiserField.Phone, '0470123456'], [FiscalOrganiserField.Email, 'els@example.com']]) {
        answers.set(id, RecordTextAnswer.create({ settings: RecordSettings.create({ id, type: RecordType.Text }), value }));
    }
    answers.set(FiscalOrganiserField.CompanyAddress, RecordAddressAnswer.create({ settings: RecordSettings.create({ id: FiscalOrganiserField.CompanyAddress, type: RecordType.Address }), address }));
    answers.set('certification.type', RecordChooseOneAnswer.create({ settings: RecordSettings.create({ id: 'certification.type', type: RecordType.ChooseOne }), selectedChoice: RecordChoice.create({ id: 'exception' }) }));
    const file = new File({ id: 'signature', server: 'https://example.com', path: 'signature.png', size: 100 });
    answers.set('signature.image', RecordImageAnswer.create({
        settings: RecordSettings.create({ id: 'signature.image', type: RecordType.Image }),
        image: Image.create({ source: file, resolutions: [new Resolution({ file, width: 400, height: 200 })] }),
    }));
    return template;
}

/**
 * The definition that the editor stored before it had the checkbox
 */
function getDefinitionWithoutCheckbox() {
    return [RecordCategory.create({
        id: 'organization',
        records: [
            RecordSettings.create({ id: FiscalOrganiserField.CompanyName, type: RecordType.Text, required: true }),
            RecordSettings.create({ id: FiscalOrganiserField.CompanyNumber, type: RecordType.Text }),
            RecordSettings.create({ id: FiscalOrganiserField.CompanyAddress, type: RecordType.Address, required: true }),
        ],
    })];
}

test.describe('The organiser of a fiscal certificate', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('is prefilled from the billing settings, also after another type was chosen first', async ({ page }) => {
        const organization = await createOrganization();
        await openDocuments(page, organization);
        await page.locator('#settings-view').getByRole('button', { name: 'Toevoegen' }).first().click();

        const type = page.locator('select', { has: page.locator('option', { hasText: 'Fiscaal attest kinderopvang' }) });
        await type.selectOption('participation');
        await type.selectOption('fiscal');

        const editor = page.locator('.st-view:visible').filter({ has: type });
        await expect(editor.getByRole('textbox', { name: 'Ondernemingsnummer' })).toHaveValue(companyNumber);
        await expect(editor.getByRole('textbox', { name: 'Naam', exact: true }).first()).toHaveValue('Scouts Gent vzw');
        await expect(editor.getByRole('textbox', { name: 'Straat en nummer' })).toHaveValue('Kerkstraat 1');
    });

    test('loses its number on the certificates when it becomes a de facto association', async ({ page }) => {
        const organization = await createOrganization();
        const group = await new GroupFactory({ organization }).create();
        const member = await new MemberFactory({ organization, birthDay: { year: new Date().getFullYear() - 8, month: 5, day: 5 } }).create();
        const registration = await new RegistrationFactory({ member, group }).create();
        await new BalanceItemFactory({ organizationId: organization.id, memberId: member.id, registrationId: registration.id, type: BalanceItemType.Registration, amount: 1, unitPrice: 75_0000 }).create();

        const template = await createDraft(organization, { groups: [group] });
        await template.save();
        await template.buildAll();

        const getCertificateNumber = async () => {
            const [document] = await Document.where({ templateId: template.id });
            return FiscalOrganiser.getCompanyNumber(document.data.fieldAnswers);
        };
        expect(await getCertificateNumber()).toBe(companyNumber);

        await openDocuments(page, organization, `/${template.id}`);
        await page.locator('main').getByText('Wijzig de invulvelden en de instellingen van het document.').click();
        await page.locator('label', { hasText: 'Feitelijke vereniging' }).click();
        await page.getByRole('button', { name: 'Opslaan' }).click();

        await expect.poll(async () => FiscalOrganiser.isDeFactoAssociation((await DocumentTemplate.getByID(template.id))!.settings.fieldAnswers)).toBe(true);
        await expect.poll(getCertificateNumber).toBeNull();
    });

    test('stays a company while its number is replaced on a template from before the checkbox', async ({ page }) => {
        const organization = await createOrganization();
        const template = await createDraft(organization);
        template.privateSettings.templateDefinition.fieldCategories = getDefinitionWithoutCheckbox();
        await template.save();

        await openDocuments(page, organization, `/${template.id}`);
        await page.locator('main').getByText('Wijzig de invulvelden en de instellingen van het document.').click();
        const number = page.getByRole('textbox', { name: 'Ondernemingsnummer' });
        await expect(number).toHaveValue(companyNumber);
        await number.fill('');

        await expect(number).toHaveValue('');
        await expect(page.getByRole('checkbox', { name: 'Feitelijke vereniging' })).not.toBeChecked();
    });

    test('can become a de facto association on a template from before the checkbox with a custom layout', async ({ page }) => {
        const organization = await createOrganization();
        const template = await createDraft(organization, { year: 2025 });
        template.privateSettings.templateDefinition.fieldCategories = getDefinitionWithoutCheckbox();
        template.privateSettings.customHtml = true;
        await template.save();

        await openDocuments(page, organization, `/${template.id}`);
        await page.locator('main').getByText('Wijzig de invulvelden en de instellingen van het document.').click();
        await page.locator('label', { hasText: 'Feitelijke vereniging' }).click();
        await page.getByRole('textbox', { name: 'Refertenummer' }).pressSequentially('12345');

        await expect(page.getByRole('textbox', { name: 'Refertenummer' })).toHaveValue('12345');
        await expect(page.getByRole('checkbox', { name: 'Feitelijke vereniging' })).toBeChecked();
    });
});
