// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/services/STPackageService';
import { DocumentTemplate, DocumentTemplateFactory, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, DocumentStatus, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';
import { chooseViewAction } from '../helpers/page/chooseViewAction.js';

test.describe('Status of a document', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('an administrator publishes a draft next to its status, and deletes the document from the menu', async ({ page }) => {
        const organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        await organization.refresh();
        const user = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const template = await new DocumentTemplateFactory({ groups: [], organizationId: organization.id, status: DocumentStatus.Draft }).createWithoutSave();
        template.settings.name = 'Deelnameattest';
        await template.save();

        const token = JSON.stringify(new TokenStruct(await SessionService.createSession(user)).encode({ version: Version }));
        await page.addInitScript(({ key, token }) => window.localStorage.setItem(key, token), { key: 'token-' + organization.id, token });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/documenten/${template.id}`);

        const view = page.locator('.st-view:visible').filter({ has: page.locator('main h1').filter({ hasText: 'Deelnameattest' }) });
        const confirm = (name: string) => page.locator('.centered-message').getByRole('button', { name }).click();

        await expect(view.getByText('Nog niet zichtbaar voor leden.')).toBeVisible({ timeout: 20_000 });
        await view.getByRole('button', { name: 'Publiceren' }).click();
        await confirm('Publiceren');
        await expect(view.getByText('Zichtbaar in het ledenportaal.')).toBeVisible();
        await expect(view.getByRole('button', { name: 'Publiceren' })).toHaveCount(0);
        expect((await DocumentTemplate.getByID(template.id))!.status).toBe(DocumentStatus.Published);

        await chooseViewAction(page, 'Verwijderen');
        await confirm('Verwijderen');
        await expect.poll(async () => (await DocumentTemplate.getByID(template.id))?.deletedAt ?? null).not.toBeNull();
    });
});
