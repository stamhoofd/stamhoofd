// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { GroupFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, RegistrationPeriod, UserFactory, WebshopFactory } from '@stamhoofd/models';
import { MollieOnboarding, MollieStatus, PermissionRole, PermissionRoleDetailed, Permissions, ResourcePermissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { DashboardPage, DashboardTab } from '../helpers/page/DashboardPage.js';
import { WorkerData } from '../helpers/worker/WorkerData.js';

test.describe('Mollie notice (organization mode)', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function createOrganization(roles: PermissionRoleDetailed[] = []) {
        const organization = await new OrganizationFactory({
            packages: [STPackageBundle.Webshops, STPackageBundle.Members],
            roles,
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        await organization.refresh();
        organization.privateMeta.mollieOnboarding = MollieOnboarding.create({
            canReceivePayments: false,
            canReceiveSettlements: false,
            status: MollieStatus.NeedsData,
        });
        await organization.save();
        return organization;
    }

    async function login(page: Page, organization: Organization, permissions: Permissions) {
        const user = await new UserFactory({ organization, permissions }).create();
        const token = new TokenStruct(await SessionService.createSession(user));
        await page.addInitScript(
            ({ organizationId, tokenString }) => window.localStorage.setItem('token-' + organizationId, tokenString),
            { organizationId: organization.id, tokenString: JSON.stringify(token.encode({ version: Version })) },
        );
    }

    function accessTo(type: PermissionsResourceType, id: string) {
        return Permissions.create({
            level: PermissionLevel.None,
            resources: new Map([[type, new Map([[id, ResourcePermissions.create({ level: PermissionLevel.Full })]])]]),
        });
    }

    async function expectNotice(page: Page) {
        await expect(page.getByText('Je kan nog geen online betalingen ontvangen via Mollie. Vraag een hoofdbeheerder om de betaalaccounts na te kijken.')).toBeVisible();
    }

    test('An administrator of one webshop sees the Mollie problem at the webshop', async ({ page }) => {
        const organization = await createOrganization();
        const webshop = await new WebshopFactory({ organizationId: organization.id, name: 'Wafelverkoop' }).create();
        await login(page, organization, accessTo(PermissionsResourceType.Webshops, webshop.id));

        const dashboard = new DashboardPage(page);
        await page.goto(dashboard.getOrganizationDashboardUrl(organization.uri));
        await dashboard.openTab(DashboardTab.Webshops);
        await page.getByTestId('webshop-menu-item').filter({ hasText: 'Wafelverkoop' }).click();
        await expectNotice(page);
    });

    test('An administrator of one group sees the Mollie problem at the group', async ({ page, pages }) => {
        const organization = await createOrganization();
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kapoenen') }).create();
        organizationPeriod.settings.rootCategory?.groupIds.push(group.id);
        await organizationPeriod.save();
        await login(page, organization, accessTo(PermissionsResourceType.Groups, group.id));

        await pages.groupOverview({ group, organization }).goto();
        await expectNotice(page);
    });

    test('An administrator with only access to the finances sees the Mollie problem at the finances', async ({ page }) => {
        const role = PermissionRoleDetailed.create({
            name: 'Penningmeester',
            accessRights: [AccessRight.OrganizationFinanceDirector],
        });
        const organization = await createOrganization([role]);
        await login(page, organization, Permissions.create({
            roles: [PermissionRole.create({ id: role.id, name: role.name })],
        }));

        await page.goto(new DashboardPage(page).getOrganizationDashboardUrl(organization.uri) + '/boekhouding');
        await expectNotice(page);
    });
});
