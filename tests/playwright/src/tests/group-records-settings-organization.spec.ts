// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Group, Organization, User } from '@stamhoofd/models';
import { GroupFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { OrganizationMetaData, OrganizationRecordsConfiguration, OrganizationType, Permissions, PropertyFilter, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import type { Pages } from '../helpers/index.js';
import { WorkerData } from '../helpers/index.js';

test.describe('Group records settings', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    async function seed(): Promise<{ organization: Organization; group: Group; user: User }> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;

        const organization = await new OrganizationFactory({
            name: `Group Records ${runId}`,
            uri: `group-records-${runId}`,
            packages: [STPackageBundle.Members],
            meta: OrganizationMetaData.create({
                type: OrganizationType.Youth,
                umbrellaOrganization: null,
                defaultEndDate: new Date(),
                defaultStartDate: new Date(),
                defaultPrices: [],
                recordsConfiguration: OrganizationRecordsConfiguration.create({
                    // Not always asked and required, so the group shows a settings button for it
                    birthDay: new PropertyFilter({ age: { $gte: 12 } }, null),
                }),
            }),
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        const period = await RegistrationPeriod.getByID(organization.periodId);
        if (!period) {
            throw new Error('Missing registration period for organization');
        }
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();

        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kapoenen') }).create();
        // A start date before the period, outside the range of the start date field in the group settings
        group.settings.startDate = new Date(period.startDate.getTime() - 30 * 24 * 60 * 60 * 1000);
        group.settings.hasCustomDates = false;
        await group.save();

        organizationPeriod.settings.rootCategory?.groupIds.push(group.id);
        await organizationPeriod.save();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        return { organization, group, user };
    }

    async function loginAs({ page, user }: { page: Page; user: User }) {
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        const organizationId = user.organizationId;

        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId, tokenString });
    }

    async function openGroupSettings({ page, pages, organization, group }: { page: Page; pages: Pages; organization: Organization; group: Group }) {
        await pages.groupOverview({ group, organization }).goto();
        await page.locator('main').getByText('Algemeen', { exact: true }).first().click();

        const editor = page.getByTestId('save-view').filter({ has: page.getByTestId('records-property-birthDay') });
        await expect(editor).toBeVisible({ timeout: 30_000 });
        return editor;
    }

    test('opening and closing the settings of a question leaves the group unchanged', async ({ page, pages }) => {
        const { organization, group, user } = await seed();
        await loginAs({ page, user });

        const editor = await openGroupSettings({ page, pages, organization, group });
        const saveButton = editor.getByTestId('save-button').first();
        await expect(saveButton).toBeDisabled();

        await editor.getByTestId('records-property-birthDay').getByRole('button').click();
        const settings = page.getByTestId('save-view').filter({ has: page.getByTestId('property-filter-input') });
        await expect(settings).toBeVisible();

        await settings.getByTestId('close-button').click();
        await expect(settings).toBeHidden();

        await expect(saveButton).toBeDisabled();
    });
});
