// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService, StripeMocker } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { GroupFactory, OrganizationFactory, OrganizationRegistrationPeriodFactory, RegistrationPeriod, UserFactory, WebshopFactory } from '@stamhoofd/models';
import { GroupType, MollieOnboarding, MollieStatus, PaymentConfiguration, PaymentMethod, PermissionRole, PermissionRoleDetailed, Permissions, ResourcePermissions, STPackageBundle, Token as TokenStruct, TranslatedString, Version, WebshopMetaData } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { DashboardPage, DashboardTab } from '../helpers/page/DashboardPage.js';
import { WorkerData } from '../helpers/worker/WorkerData.js';

test.describe('Payment account warnings (organization mode)', () => {
    let stripeMocker: StripeMocker;

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.beforeEach(() => {
        stripeMocker = new StripeMocker();
        stripeMocker.start();
    });

    test.afterEach(async () => {
        stripeMocker.stop();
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

        const account = await stripeMocker.createStripeAccount(organization.id);
        const deadline = Math.floor(new Date(2030, 0, 15).getTime() / 1000);
        account.meta.requirements.current_deadline = deadline;
        await account.save();
        // The payment accounts refresh the account when they open
        stripeMocker.accountChanges.set(account.accountId, { requirements: { current_deadline: deadline } });

        // The registrations go through Stripe
        organization.meta.registrationPaymentConfiguration.paymentMethods = [PaymentMethod.Bancontact];
        organization.privateMeta.registrationPaymentConfiguration.stripeAccountId = account.id;
        await organization.save();
        return organization;
    }

    async function createWebshop(organization: Organization, name: string, paymentMethods: PaymentMethod[]) {
        return await new WebshopFactory({
            organizationId: organization.id,
            name,
            meta: WebshopMetaData.patch({ paymentConfiguration: PaymentConfiguration.patch({ paymentMethods: paymentMethods as any }) }),
        }).create();
    }

    async function createGroup(organization: Organization) {
        const period = (await RegistrationPeriod.getByID(organization.periodId))!;
        const organizationPeriod = await new OrganizationRegistrationPeriodFactory({ organization, period }).create();
        const group = await new GroupFactory({ organization, period, name: new TranslatedString('Kapoenen') }).create();
        organizationPeriod.settings.rootCategory?.groupIds.push(group.id);
        await organizationPeriod.save();
        return group;
    }

    async function openWebshop(page: Page, organization: Organization, name = 'Wafelverkoop') {
        const dashboard = new DashboardPage(page);
        await page.goto(dashboard.getOrganizationDashboardUrl(organization.uri));
        await dashboard.openTab(DashboardTab.Webshops);
        // The webshop loads the accounts again, after the start view
        const request = page.waitForRequest(request => request.url().includes('/stripe/accounts'));
        await page.getByTestId('webshop-menu-item').filter({ hasText: name }).click();
        await expect(page.getByTestId('open-orders-button')).toBeVisible();
        await (await request).response();
    }

    async function login(page: Page, organization: Organization, permissions: Permissions) {
        const user = await new UserFactory({ organization, permissions }).create();
        const token = new TokenStruct(await SessionService.createSession(user));
        await page.addInitScript(
            ({ organizationId, tokenString }) => window.localStorage.setItem('token-' + organizationId, tokenString),
            { organizationId: organization.id, tokenString: JSON.stringify(token.encode({ version: Version })) },
        );
    }

    function accessTo(type: PermissionsResourceType, ...ids: string[]) {
        return Permissions.create({
            level: PermissionLevel.None,
            resources: new Map([[type, new Map(ids.map(id => [id, ResourcePermissions.create({ level: PermissionLevel.Full })]))]]),
        });
    }

    /** For administrators who can't open the payment accounts */
    async function expectNotices(page: Page, { stripe, mollie }: { stripe: boolean; mollie: boolean }) {
        const stripeNotice = page.getByText(/De gegevens bij Stripe moeten in orde zijn voor .+ Vraag een hoofdbeheerder/);
        const mollieNotice = page.getByText('Je kan nog geen online betalingen ontvangen via Mollie. Vraag een hoofdbeheerder');
        await expect(stripeNotice).toHaveCount(stripe ? 1 : 0);
        await expect(mollieNotice).toHaveCount(mollie ? 1 : 0);
        await expect(page.getByRole('button', { name: 'Nakijken' })).toHaveCount(0);
    }

    test('An administrator of webshops only sees the problems of the payment account of each webshop', async ({ page }) => {
        const organization = await createOrganization();
        const webshops = [
            await createWebshop(organization, 'Wafelverkoop', [PaymentMethod.Bancontact]),
            await createWebshop(organization, 'Eetfestijn', [PaymentMethod.Transfer]),
        ];
        await login(page, organization, accessTo(PermissionsResourceType.Webshops, ...webshops.map(w => w.id)));

        // Mollie is used when no Stripe account is selected
        await openWebshop(page, organization, 'Wafelverkoop');
        await expectNotices(page, { stripe: false, mollie: true });

        await openWebshop(page, organization, 'Eetfestijn');
        await expectNotices(page, { stripe: false, mollie: false });
    });

    test('An administrator of one group sees the problems of the payment account of the registrations', async ({ page, pages }) => {
        const organization = await createOrganization();
        const group = await createGroup(organization);
        const waitingList = await new GroupFactory({ organization, type: GroupType.WaitingList, name: new TranslatedString('Wachtlijst Kapoenen') }).create();
        group.waitingListId = waitingList.id;
        await group.save();
        await login(page, organization, accessTo(PermissionsResourceType.Groups, group.id, waitingList.id));

        await pages.groupOverview({ group, organization }).goto();
        await expectNotices(page, { stripe: true, mollie: false });

        await test.step('a waiting list has no payments', async () => {
            // The message only appears after the accounts are loaded
            let loadedAccounts = false;
            page.on('request', (request) => {
                loadedAccounts ||= request.url().includes('/stripe/accounts');
            });
            await page.locator('main').getByText('Wachtlijst Kapoenen').click();
            await expect(page.locator('main').getByRole('heading', { name: 'Wachtlijst Kapoenen' }).first()).toBeVisible();
            expect(loadedAccounts).toBe(false);
        });
    });

    test('An administrator with only access to the finances sees the problems at the finances', async ({ page }) => {
        const role = PermissionRoleDetailed.create({
            name: 'Penningmeester',
            accessRights: [AccessRight.OrganizationFinanceDirector],
        });
        const organization = await createOrganization([role]);
        await login(page, organization, Permissions.create({
            roles: [PermissionRole.create({ id: role.id, name: role.name })],
        }));

        await page.goto(new DashboardPage(page).getOrganizationDashboardUrl(organization.uri) + '/boekhouding');
        await expectNotices(page, { stripe: true, mollie: true });
    });

    test('A full administrator can open the payment accounts from a webshop, a group, the finances and the settings', async ({ page, pages }) => {
        const organization = await createOrganization();
        await createWebshop(organization, 'Wafelverkoop', [PaymentMethod.Bancontact]);
        const group = await createGroup(organization);
        await login(page, organization, Permissions.create({ level: PermissionLevel.Full }));
        const dashboardUrl = new DashboardPage(page).getOrganizationDashboardUrl(organization.uri);

        const stripeProblem = page.getByText('Breng je gegevens bij Stripe in orde');
        const mollieProblem = page.getByText('Je kan nog geen online betalingen ontvangen via Mollie. Kijk na');
        const views = [
            { name: 'webshop', open: () => openWebshop(page, organization), problems: [mollieProblem] },
            { name: 'group', open: () => pages.groupOverview({ group, organization }).goto(), problems: [stripeProblem] },
            { name: 'finances', open: () => page.goto(dashboardUrl + '/boekhouding'), problems: [stripeProblem, mollieProblem] },
            { name: 'settings', open: () => page.goto(dashboardUrl + '/instellingen'), problems: [stripeProblem, mollieProblem] },
        ];
        // Before the payment accounts check the Mollie account again
        for (const { name, open, problems } of views) {
            await test.step(`${name} shows the problems`, async () => {
                await open();
                for (const problem of problems) {
                    await expect(problem).toBeVisible();
                }
            });
        }
        for (const { name, open, problems } of views) {
            await test.step(`${name} opens the payment accounts`, async () => {
                await open();
                await problems[0].click();
                await expect(page).toHaveURL(/\/betaal-accounts$/);
                await expect(page.getByRole('heading', { name: 'Betaalaccounts', level: 1 }).first()).toBeVisible();
            });
        }

        await test.step('the link to the payment accounts works after coming back from Stripe', async () => {
            await page.goto(dashboardUrl + '/boekhouding/betaal-accounts');
            await expect(page.getByRole('heading', { name: 'Betaalaccounts', level: 1 }).first()).toBeVisible();
        });
    });
});
