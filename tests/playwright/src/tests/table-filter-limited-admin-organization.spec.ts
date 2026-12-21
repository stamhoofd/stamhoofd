// test should always be imported first
import { test, setup } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilterTypes';
import { decodeFilterFromUrl, encodeFilterForUrl } from '@stamhoofd/common-filters/StamhoofdFilterUrl';
import type { Group, Organization, User } from '@stamhoofd/models';
import { GroupFactory, MemberFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, RegistrationFactory, RegistrationPeriod, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { appToUri, GroupCategory, GroupCategorySettings, Permissions, ResourcePermissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/index.js';

/**
 * An admin with access to Welpen (full) and Givers (read) only, as in the QA round of the filters (STA-1860).
 */
test.describe('The filters of an admin with limited rights @filter-limited-admin', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed(): Promise<{ organization: Organization; user: User; kapoenen: Group; givers: Group }> {
        const runId = `${WorkerData.id}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
        const organization = await new OrganizationFactory({
            name: `Filter limited admin ${runId}`,
            uri: `filter-limited-admin-${runId}`,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        const period = await RegistrationPeriod.getByID(organization.periodId);
        if (!period) {
            throw new Error('Missing registration period for organization');
        }
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();

        const groups: Record<string, Group> = {};
        for (const name of ['Kapoenen', 'Welpen', 'Givers']) {
            const group = await new GroupFactory({ organization, period, name: new TranslatedString(name) }).create();
            const member = await new MemberFactory({ organization, firstName: `Lid ${name}`, lastName: 'Test' }).create();
            await new RegistrationFactory({ member, group }).create();
            groups[name] = group;
        }

        const category = GroupCategory.create({
            settings: GroupCategorySettings.create({ name: 'Takken' }),
            groupIds: Object.values(groups).map(group => group.id),
        });
        organizationPeriod.settings.categories.push(category);
        organizationPeriod.settings.rootCategory?.categoryIds.push(category.id);
        await organizationPeriod.save();

        const user = await new UserFactory({
            firstName: 'Beperkte',
            lastName: 'Leiding',
            email: `filter-limited-admin-${runId}@test.be`,
            organization,
            permissions: Permissions.create({
                level: PermissionLevel.None,
                resources: new Map([[PermissionsResourceType.Groups, new Map([
                    [groups.Welpen.id, ResourcePermissions.create({ level: PermissionLevel.Full })],
                    [groups.Givers.id, ResourcePermissions.create({ level: PermissionLevel.Read })],
                ])]]),
            }),
        }).create();

        return { organization, user, kapoenen: groups.Kapoenen, givers: groups.Givers };
    }

    async function openAllMembers(page: Page, { organization, user }: { organization: Organization; user: User }) {
        const token = await SessionService.createSession(user);
        const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));
        await page.context().addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });

        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}`);
        // With more than one group, all members is the default view
        await expect(page.locator('.title-suffix')).toHaveText('2');
    }

    async function filterOnGivers(page: Page) {
        await page.locator('.input-with-buttons').getByRole('button', { name: 'Filter' }).click();
        const sheet = page.locator('.positionable-sheet');
        // There are no activities or waiting lists the admin can read, so those filters would open to an empty list
        await expect(sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true })).toBeVisible();
        await expect(sheet.getByRole('option', { name: 'Activiteit', exact: true })).toHaveCount(0);
        await expect(sheet.getByRole('option', { name: 'Wachtlijst', exact: true })).toHaveCount(0);
        await sheet.getByRole('option', { name: 'Leeftijdsgroep', exact: true }).click();
        await expect(sheet.getByRole('option', { name: /Givers/ })).toBeVisible();
        await expect(sheet.getByRole('option', { name: /Welpen/ })).toBeVisible();
        await expect(sheet.getByRole('option', { name: /Kapoenen/ })).toHaveCount(0);

        await sheet.getByRole('option', { name: /Givers/ }).click();
        await expect(page.locator('.title-suffix')).toHaveText('1 van 2');
    }

    test('the age group filter only offers the groups the admin can read', async ({ page }) => {
        test.setTimeout(120_000);
        const seeded = await seed();
        await openAllMembers(page, seeded);
        await filterOnGivers(page);
    });

    test('a link with a filter on a group the admin cannot read offers to clear the filter', async ({ page }) => {
        test.setTimeout(120_000);
        const seeded = await seed();
        await openAllMembers(page, seeded);

        // The same filter on a group the admin cannot read, such as in a link from an admin with more rights
        await filterOnGivers(page);
        // Escape goes back one view at a time
        await expect(async () => {
            await page.keyboard.press('Escape');
            await expect(page.locator('.positionable-sheet')).toHaveCount(0, { timeout: 500 });
        }).toPass();
        await expect(page).toHaveURL(/[?&]filter=/);
        const url = new URL(page.url());
        // A relation filter keeps the name of each value, for its pill. Rison quotes an id that starts with a digit, so
        // the group changes in the decoded filter, not in the text of the URL.
        const filter = JSON.stringify(decodeFilterFromUrl(url.searchParams.get('filter')!));
        expect(filter).toContain(seeded.givers.id);
        url.searchParams.set('filter', encodeFilterForUrl(JSON.parse(filter.replaceAll(seeded.givers.id, seeded.kapoenen.id).replaceAll('Givers', 'Kapoenen')) as StamhoofdFilter));
        await page.goto(url.toString());

        const errorBox = page.locator('main > .error-box');
        await expect(errorBox).toContainText('Je hebt geen toegang tot leden uit Kapoenen');
        await expect(page.getByTestId('filter-pill')).toHaveText([/Leeftijdsgroep\s*is\s*Kapoenen/]);
        await expect(errorBox.getByRole('button', { name: 'Opnieuw' })).toHaveCount(0);
        // The total alone would read as the result of the filter
        await expect(page.locator('.title-suffix')).toHaveCount(0);

        await errorBox.getByRole('button', { name: 'Filter wissen' }).click();
        await expect(errorBox).toHaveCount(0);
        await expect(page.getByTestId('filter-pill')).toHaveCount(0);
        await expect(page.locator('.title-suffix')).toHaveText('2');
    });
});
