// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { DeletionLogService } from '@stamhoofd/backend/services/DeletionLogService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { Document, DocumentTemplateFactory, GroupFactory, MemberFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, RegistrationFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { appToUri, DocumentData, DocumentStatus, GroupCategory, GroupCategorySettings, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TableHelper, WorkerData } from '../helpers/index.js';

test.describe('Deleted rows disappear before the table is loaded again', () => {
    const addToDeletionLog = DeletionLogService.add;

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        // There is no file storage to keep the log in
        DeletionLogService.add = () => Promise.resolve();
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    test.afterAll(() => {
        DeletionLogService.add = addToDeletionLog;
    });

    async function createOrganization({ list }: { list: boolean }) {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        await organization.refresh();
        if (list) {
            organization.privateMeta.featureFlags.push('table-list-view');
            await organization.save();
        }
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const [group, other] = await Promise.all(['Kapoenen', 'Welpen'].map(name => new GroupFactory({ organization, period, name: new TranslatedString(name) }).create()));
        const category = GroupCategory.create({ settings: GroupCategorySettings.create({ name: 'Takken' }), groupIds: [group.id, other.id] });
        organizationPeriod.settings.categories.push(category);
        organizationPeriod.settings.rootCategory?.categoryIds.push(category.id);
        await organizationPeriod.save();
        for (const firstName of ['Anna', 'Bram', 'Cas']) {
            const member = await new MemberFactory({ organization, details: MemberDetails.create({ firstName, lastName: 'Peeters' }), generateData: false }).create();
            await new RegistrationFactory({ member, group }).create();
        }
        return organization;
    }

    async function open(page: Page, organization: Organization, path: string) {
        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ key, token }) => window.localStorage.setItem(key, token), { key: 'token-' + organization.id, token });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/${path}`);
    }

    /** Opens the menu of the row, and deletes it while the table can't load again. */
    async function deleteRow(page: Page, action: string, confirm: () => Promise<void>) {
        const table = new TableHelper(page);
        await expect(table.getRows()).toHaveCount(3, { timeout: 20_000 });
        await table.getRow('Bram').click({ button: 'right' });

        let release!: () => void;
        const released = new Promise<void>(resolve => release = resolve);
        let waiting = 0;
        await page.route(url => /\/(?:members|registrations|documents)(?:\/count)?$/.test(url.pathname), async (route) => {
            if (route.request().method() === 'GET') {
                waiting++;
                await released;
            }
            await route.continue();
        });

        await page.getByTestId('context-menu-item-title').filter({ hasText: action }).click();
        await confirm();
        await expect(table.getRow('Bram')).toHaveCount(0);
        await expect(table.getRows()).toHaveCount(2);
        await expect(table.getResultCount()).toHaveText('2');
        expect(waiting).toBeGreaterThan(0);

        const reloaded = page.waitForResponse(response => /\/(?:members|registrations|documents)$/.test(new URL(response.url()).pathname) && response.request().method() === 'GET');
        release();
        await reloaded;
        await expect(table.getRow('Anna')).toHaveCount(1);
        await expect(table.getRows()).toHaveCount(2);
    }

    const save = (page: Page) => page.getByTestId('save-view').getByTestId('save-button').click();

    test('after unregistering a member from a group', async ({ page }) => {
        const organization = await createOrganization({ list: true });
        await open(page, organization, 'leden/kapoenen/inschrijvingen');
        await deleteRow(page, 'Uitschrijven', () => save(page));
    });

    test('after unregistering a member from a category', async ({ page }) => {
        const organization = await createOrganization({ list: false });
        await open(page, organization, 'leden');
        await page.getByTestId('members-menu').getByText('Takken', { exact: true }).click();
        await page.getByText('Alle leden in deze categorie').click();
        await deleteRow(page, 'Uitschrijven', () => save(page));
    });

    test('after deleting a member', async ({ page }) => {
        const organization = await createOrganization({ list: true });
        await open(page, organization, 'leden/alle-leden');
        await deleteRow(page, 'Lid definitief verwijderen', async () => {
            const view = page.getByTestId('delete-view');
            await view.locator('input.input').fill('Bram Peeters');
            await view.getByTestId('checkbox').click();
            await view.getByTestId('save-button').click();
        });
    });

    test('after deleting a document of a published template', async ({ page }) => {
        const organization = await createOrganization({ list: false });
        const template = await new DocumentTemplateFactory({ groups: [], organizationId: organization.id, status: DocumentStatus.Published }).createWithoutSave();
        await template.save();
        for (const name of ['Anna', 'Bram', 'Cas']) {
            const document = new Document();
            document.organizationId = organization.id;
            document.templateId = template.id;
            document.status = DocumentStatus.Published;
            document.data = DocumentData.create({ name: 'Attest', description: name });
            await document.save();
        }
        await open(page, organization, `documenten/${template.id}/documenten`);
        await deleteRow(page, 'Verwijderen', () => page.locator('.centered-message').getByRole('button', { name: 'Verwijderen' }).click());
    });
});
