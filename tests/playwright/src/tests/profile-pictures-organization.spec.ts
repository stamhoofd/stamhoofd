// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { GroupFactory, Member, MemberFactory, OrganizationFactory, RegistrationFactory, User, UserFactory } from '@stamhoofd/models';
import { appToUri, MemberDetails, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { createPhoto, getImageEditor } from '../helpers/imageEditor.js';
import { WorkerData } from '../helpers/index.js';

test.describe('Profile pictures', () => {
    const storage = new FakeFileStorage();
    let organization: Organization;
    let user: User;
    let member: Member;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');

        await storage.start();

        organization = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        organization.privateMeta.featureFlags = ['table-list-view', profilePictureFeatureFlag];
        await organization.save();

        user = await new UserFactory({ firstName: 'Sofie', lastName: 'Claes', email: `sofie-${WorkerData.id}@example.com`, organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const group = await new GroupFactory({ organization, price: 0 }).create();
        member = await new MemberFactory({ organization, details: MemberDetails.create({ firstName: 'Lotte', lastName: 'Peeters' }) }).create();
        await new RegistrationFactory({ member, group }).create();
    });

    test.afterAll(async () => {
        storage.stop();
        await WorkerData.resetDatabase();
    });

    test.beforeEach(async ({ page }) => {
        await storage.route(page);
        const token = await SessionService.createSession(user);
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), {
            id: organization.id,
            token: JSON.stringify(new TokenStruct(token).encode({ version: Version })),
        });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);
        await expect(page.getByTestId('table-row')).toHaveCount(1);
    });

    test('an administrator crops their own picture, and can still change the crop until the view closes', async ({ page }) => {
        await page.locator('.account-switcher:visible').click();
        await page.getByText('Mijn account').first().click();
        const account = page.locator('#account-view');
        const picture = account.getByTestId('profile-picture-input');
        const editor = getImageEditor(page);

        await picture.locator('input[type=file]').setInputFiles(await createPhoto(page));
        await expect(editor.frame).toBeVisible();
        await expect(editor.reset).toHaveCount(0);
        const widest = await editor.scale();
        await editor.zoomIn.click();
        await expect(editor.reset).toBeVisible();
        await expect.poll(editor.scale).toBeCloseTo(widest * 1.25, 3);

        // Without a connection the crop is not lost
        await page.route('**/upload-image*', route => route.abort('internetdisconnected'));
        await editor.save.click();
        await expect(editor.view.locator('.error-box')).toBeVisible();
        expect(await editor.reset.count()).toBe(1);
        await page.unroute('**/upload-image*');
        await editor.save.click();
        await expect(editor.view).toHaveCount(0);
        await expect(picture.locator('img')).toBeVisible();

        // The whole photo is still there, with the same crop
        await picture.getByRole('button', { name: 'Bijsnijden' }).click();
        await expect(editor.frame).toBeVisible();
        expect(await editor.photoWidth()).toBe(1200);
        await editor.reset.click();
        await expect(editor.reset).toHaveCount(0);
        await editor.save.click();
        await expect(editor.view).toHaveCount(0);

        await account.locator('#submit').click();
        await expect.poll(async () => (await User.getByID(user.id))!.profilePicture?.resolutions.map(({ width, height }) => [width, height])).toEqual([[240, 240]]);

        // Not a reload: that opens the account view again when it was still closing
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);
        await expect(page.getByTestId('account-picture').locator('img')).toBeVisible();

        // Only the chosen part was uploaded
        await page.locator('.account-switcher:visible').click();
        await page.getByText('Mijn account').first().click();
        await picture.getByRole('button', { name: 'Bijsnijden' }).click();
        await expect(editor.frame).toBeVisible();
        expect(await editor.photoWidth()).toBeLessThan(1200);
    });

    test('an administrator adds a picture to a member, which shows in the list', async ({ page }) => {
        const row = page.getByTestId('table-row').filter({ hasText: 'Lotte Peeters' });
        await expect(row.locator('[data-initials=LP]')).toBeVisible();
        await row.getByRole('button').last().click();
        await page.getByTestId('edit-member-button').click();
        const picture = page.getByTestId('profile-picture-input');
        const editor = getImageEditor(page);

        await picture.locator('input[type=file]').setInputFiles(await createPhoto(page));
        await expect(editor.frame).toBeVisible();
        await editor.save.click();
        await expect(editor.view).toHaveCount(0);
        await expect(picture.locator('img')).toBeVisible();
        await page.getByTestId('save-view').last().getByTestId('save-button').click();
        await expect.poll(async () => (await Member.getByID(member.id))!.details.profilePicture !== null).toBe(true);

        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/leden/allemaal`);
        await expect(row.locator('img')).toBeVisible();
    });
});
