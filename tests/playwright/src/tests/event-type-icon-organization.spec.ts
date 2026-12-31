// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { Organization, OrganizationFactory, UserFactory } from '@stamhoofd/models';
import { appToUri, OrganizationEventType, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { eventTypesFeatureFlag } from '@stamhoofd/structures/helpers/eventTypesFeature.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { FakeFileStorage } from '../helpers/FakeFileStorage.js';
import { createPhoto } from '../helpers/imageEditor.js';
import { WorkerData } from '../helpers/index.js';

test.describe('Icon of an event type', () => {
    const storage = new FakeFileStorage();

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        await storage.start();
    });

    test.afterAll(async () => {
        storage.stop();
        await WorkerData.resetDatabase();
    });

    test('an administrator chooses an icon with a color, and then an own image', async ({ page }) => {
        const { id } = await new OrganizationFactory({ packages: [STPackageBundle.Members] }).create();
        await STPackageService.updateOrganizationPackages(id);
        // With the packages in its meta
        const organization = (await Organization.getByID(id))!;
        organization.privateMeta.featureFlags = [eventTypesFeatureFlag];
        organization.meta.eventTypes = [OrganizationEventType.create({ name: 'Repetitie' })];
        await organization.save();
        const admin = await new UserFactory({ organization, permissions: Permissions.create({ level: PermissionLevel.Full }) }).create();
        const token = await SessionService.createSession(admin);
        await page.addInitScript(({ id, token }) => window.localStorage.setItem('token-' + id, token), {
            id: organization.id,
            token: JSON.stringify(new TokenStruct(token).encode({ version: Version })),
        });
        await storage.route(page);
        const getType = async () => (await Organization.getByID(organization.id))!.meta.eventTypes[0];
        const row = page.getByTestId('event-type-row');
        const picker = page.getByTestId('icon-picker');

        const openSettings = async () => {
            await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/instellingen`);
            await page.getByText('Ledenadministratie').first().click();
        };
        const openTypes = async () => {
            await openSettings();
            await page.getByTestId('event-types-button').click();
        };

        await openTypes();
        await row.click();
        await picker.click();
        await page.getByRole('radio', { name: 'Paars' }).click();
        await page.getByPlaceholder('Zoek een icoon').fill('gitaar');
        await page.getByRole('option').first().click();
        await page.getByTestId('save-button').click();
        await expect(row.locator('.icon.guitar')).toBeVisible();
        expect(await getType()).toMatchObject({ icon: { name: 'guitar' }, color: '#7c4dff' });

        await row.click();
        await picker.click();
        await page.getByRole('button', { name: 'Eigen icoon' }).click();
        await page.getByTestId('icon-file-input').setInputFiles(await createPhoto(page));
        await page.getByRole('button', { name: 'Icoon gebruiken' }).click();
        await expect(picker.locator('img')).toBeVisible();
        await page.getByTestId('save-button').click();
        await expect(row.locator('img')).toBeVisible();

        await openTypes();
        await expect(row.locator('img')).toBeVisible();
        const { icon } = await getType();
        expect(icon).toMatchObject({ name: null, svg: null });
        expect(icon!.image!.resolutions).toHaveLength(1);

        // Attendance has its own feature flag
        const typesButton = page.getByTestId('event-types-button');
        const attendanceButton = page.getByTestId('attendance-settings-button');
        await openSettings();
        await expect(typesButton).toBeVisible();
        await expect(attendanceButton).toHaveCount(0);

        await organization.refresh();
        organization.privateMeta.featureFlags = [attendanceFeatureFlag];
        await organization.save();
        await openSettings();
        await expect(attendanceButton).toBeVisible();
        await expect(typesButton).toHaveCount(0);
    });
});
