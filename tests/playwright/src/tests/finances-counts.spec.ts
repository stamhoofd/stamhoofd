// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import type { Organization, User } from '@stamhoofd/models';
import { BalanceItemFactory, BalanceItemPayment, CachedBalance, MemberFactory, OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    appToUri,
    PaymentMethod,
    PaymentStatus,
    PaymentType,
    PermissionRole,
    PermissionRoleDetailed,
    Permissions,
    ReceivableBalanceType,
    STPackageBundle,
    Token as TokenStruct,
    Version,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { TableHelper, WorkerData } from '../helpers/index.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    const organizationId = user.organizationId;
    await page.addInitScript(({ organizationId, tokenString }) => {
        window.localStorage.setItem('token-' + organizationId, tokenString);
    }, { organizationId, tokenString });
}

async function createOrganization(name: string) {
    const organization = await new OrganizationFactory({
        name: `${name}${WorkerData.id}`,
        packages: [STPackageBundle.Members],
    }).create();
    await STPackageService.updateOrganizationPackages(organization.id);
    return organization;
}

/** A member who owes the organization an amount, optionally with a payment for it. */
async function createMemberBalance({ organization, firstName, price, payment }: { organization: Organization; firstName: string; price: number; payment?: { method: PaymentMethod; status: PaymentStatus } }) {
    const member = await new MemberFactory({ organization, firstName, lastName: 'Peeters' }).create();
    const paid = payment?.status === PaymentStatus.Succeeded;

    const balanceItem = await new BalanceItemFactory({
        organizationId: organization.id,
        memberId: member.id,
        amount: 1,
        unitPrice: price,
        pricePaid: payment && paid ? price : 0,
        pricePending: payment && !paid ? price : 0,
    }).create();

    if (payment) {
        const model = new Payment();
        model.organizationId = organization.id;
        model.method = payment.method;
        model.status = payment.status;
        model.type = PaymentType.Payment;
        model.price = price;
        model.paidAt = paid ? new Date() : null;
        model.transferDescription = payment.method === PaymentMethod.Transfer ? `Lidgeld ${firstName}` : null;
        await model.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = model.id;
        balanceItemPayment.organizationId = organization.id;
        balanceItemPayment.price = price;
        await balanceItemPayment.save();
    }

    await CachedBalance.updateForObjects(organization.id, [member.id], ReceivableBalanceType.member);
}

/**
 * Two open transfers (Eva and Jan), and four members who still owe something (Eva, Jan, Lies and Mia).
 * Mia is paying online, so that payment is not a transfer to check. Tom paid his transfer: he is in neither list.
 */
async function createOpenBalances(organization: Organization) {
    await createMemberBalance({ organization, firstName: 'Eva', price: 12_5000, payment: { method: PaymentMethod.Transfer, status: PaymentStatus.Created } });
    await createMemberBalance({ organization, firstName: 'Jan', price: 24_5000, payment: { method: PaymentMethod.Transfer, status: PaymentStatus.Pending } });
    await createMemberBalance({ organization, firstName: 'Lies', price: 30_0000 });
    await createMemberBalance({ organization, firstName: 'Tom', price: 20_0000, payment: { method: PaymentMethod.Transfer, status: PaymentStatus.Succeeded } });
    await createMemberBalance({ organization, firstName: 'Mia', price: 18_5000, payment: { method: PaymentMethod.Bancontact, status: PaymentStatus.Pending } });
}

async function createAdmin(organization: Organization, permissions: Permissions) {
    return await new UserFactory({
        email: `admin-finances-counts-${WorkerData.id}-${Date.now()}@test.be`,
        organization,
        permissions,
    }).create();
}

function isCountRequest(url: string, path: '/payments/count' | '/receivable-balances/count') {
    return new URL(url).pathname.endsWith(path);
}

async function openFinances(page: Page, organization: Organization) {
    await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/boekhouding`);
    await page.getByTestId('open-transfers-table').waitFor();
}

test.describe('Counts in the finances menu @finances-counts', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test('shows how many transfers and balances are open, like the tables, and follows a transfer that is marked as paid', async ({ page }) => {
        const organization = await createOrganization('FinancesCounts');
        await createOpenBalances(organization);
        const admin = await createAdmin(organization, Permissions.create({ level: PermissionLevel.Full }));
        await loginAs({ page, user: admin });

        await openFinances(page, organization);
        const transfersCount = page.getByTestId('open-transfers-count');
        const balancesCount = page.getByTestId('receivable-balances-count');
        await expect(transfersCount).toHaveText('2');
        await expect(balancesCount).toHaveText('4');

        // The receivable balances table lists the same members
        const table = new TableHelper(page);
        await page.getByTestId('open-receivable-balances-table').click();
        await table.waitForFirstRow();
        await expect(table.getRows()).toHaveCount(4);
        await expect(table.getResultCount()).toHaveText(/^4\b/);

        // The transfers table lists the same transfers
        await page.getByRole('button', { name: 'Terug' }).click();
        await page.getByTestId('open-transfers-table').click();
        await expect(table.getRow('Lidgeld Eva')).toHaveCount(1);
        await expect(table.getRows()).toHaveCount(2);
        await expect(table.getResultCount()).toHaveText(/^2\b/);

        // Eva's transfer arrived: one transfer less to check, and Eva owes nothing anymore
        await table.toggleSelectRow('Lidgeld Eva');
        await table.clickAction('Markeer als betaald');
        const confirmation = page.getByTestId('centered-message');
        await confirmation.getByRole('button', { name: 'Markeer als betaald' }).click();
        await expect(table.getRows()).toHaveCount(1, { timeout: 20_000 });

        await page.getByRole('button', { name: 'Terug' }).click();
        await expect(transfersCount).toHaveText('1');
        await expect(balancesCount).toHaveText('3');
    });

    test('shows no count when nothing is open', async ({ page }) => {
        const organization = await createOrganization('FinancesNoCounts');
        await createMemberBalance({ organization, firstName: 'Tom', price: 20_0000, payment: { method: PaymentMethod.Transfer, status: PaymentStatus.Succeeded } });
        const admin = await createAdmin(organization, Permissions.create({ level: PermissionLevel.Full }));
        await loginAs({ page, user: admin });

        const transfersCounted = page.waitForResponse(response => isCountRequest(response.url(), '/payments/count'));
        const balancesCounted = page.waitForResponse(response => isCountRequest(response.url(), '/receivable-balances/count'));
        await openFinances(page, organization);
        expect((await transfersCounted).ok()).toBe(true);
        expect((await balancesCounted).ok()).toBe(true);

        // Opening a table and coming back gives the menu time to show the counts
        await page.getByTestId('open-transfers-table').click();
        await expect(page.getByTestId('table')).toBeVisible();
        await page.getByRole('button', { name: 'Terug' }).click();

        await expect(page.getByTestId('open-receivable-balances-table')).toBeVisible();
        await expect(page.getByTestId('open-transfers-count')).toHaveCount(0);
        await expect(page.getByTestId('receivable-balances-count')).toHaveCount(0);
    });

    test('does not count the balances for an administrator who only manages payments', async ({ page }) => {
        const organization = await createOrganization('FinancesPaymentsOnly');
        await createOpenBalances(organization);
        const role = PermissionRoleDetailed.create({ name: 'Betalingen', accessRights: [AccessRight.OrganizationManagePayments] });
        organization.privateMeta.roles = [role];
        await organization.save();
        const admin = await createAdmin(organization, Permissions.create({ level: PermissionLevel.None, roles: [PermissionRole.create(role)] }));
        await loginAs({ page, user: admin });

        let balancesCounted = false;
        page.on('request', (request) => {
            if (isCountRequest(request.url(), '/receivable-balances/count')) {
                balancesCounted = true;
            }
        });

        await openFinances(page, organization);
        await expect(page.getByTestId('open-transfers-count')).toHaveText('2');
        expect(balancesCounted).toBe(false);
    });

    test('counts the balances when the administrator gets the right while the menu is open', async ({ page }) => {
        const organization = await createOrganization('FinancesRightChanges');
        await createOpenBalances(organization);
        const role = PermissionRoleDetailed.create({ name: 'Betalingen', accessRights: [AccessRight.OrganizationManagePayments] });
        organization.privateMeta.roles = [role];
        await organization.save();
        const admin = await createAdmin(organization, Permissions.create({ level: PermissionLevel.None, roles: [PermissionRole.create(role)] }));
        await loginAs({ page, user: admin });
        await page.clock.install();
        await page.clock.resume();

        await openFinances(page, organization);
        await expect(page.getByTestId('open-transfers-count')).toHaveText('2');
        await expect(page.getByTestId('open-receivable-balances-table')).toHaveCount(0);

        await organization.refresh();
        organization.privateMeta.roles[0].accessRights = [AccessRight.OrganizationFinanceDirector];
        await organization.save();

        // Going back to a tab after more than 5 minutes refreshes the permissions
        await page.clock.fastForward(6 * 60_000);
        await page.clock.resume();
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

        await expect(page.getByTestId('receivable-balances-count')).toHaveText('4');
    });

    test('only counts the transfers for an organization without member administration', async ({ page }) => {
        const organization = await new OrganizationFactory({
            name: `FinancesWebshopsOnly${WorkerData.id}`,
            packages: [STPackageBundle.Webshops],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        await createOpenBalances(organization);
        const admin = await createAdmin(organization, Permissions.create({ level: PermissionLevel.Full }));
        await loginAs({ page, user: admin });

        let balancesCounted = false;
        page.on('request', (request) => {
            if (isCountRequest(request.url(), '/receivable-balances/count')) {
                balancesCounted = true;
            }
        });

        await openFinances(page, organization);
        await expect(page.getByTestId('open-transfers-count')).toHaveText('2');

        await expect(page.getByTestId('open-receivable-balances-table')).toHaveCount(0);
        expect(balancesCounted).toBe(false);
    });

    test('shows no count and no error when the counts cannot be loaded', async ({ page }) => {
        const organization = await createOrganization('FinancesCountsFail');
        await createOpenBalances(organization);
        const admin = await createAdmin(organization, Permissions.create({ level: PermissionLevel.Full }));
        await loginAs({ page, user: admin });

        await openFinances(page, organization);
        await expect(page.getByTestId('open-transfers-count')).toHaveText('2');
        await expect(page.getByTestId('receivable-balances-count')).toHaveText('4');

        // From now on the counts fail. Only the menu counts the balances: the transfers table also counts the transfers itself.
        let failedBalances = 0;
        await page.route(url => isCountRequest(url.toString(), '/payments/count'), async (route) => {
            await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        });
        await page.route(url => isCountRequest(url.toString(), '/receivable-balances/count'), async (route) => {
            failedBalances++;
            await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        });

        // The tables still open
        await page.getByTestId('open-transfers-table').click();
        await expect(new TableHelper(page).getRows()).toHaveCount(2);

        // Coming back counts again, which fails: the old numbers disappear, without an error
        await page.getByRole('button', { name: 'Terug' }).click();
        await expect.poll(() => failedBalances).toBe(1);
        await expect(page.getByTestId('open-transfers-table')).toBeVisible();
        await expect(page.getByTestId('open-transfers-count')).toHaveCount(0);
        await expect(page.getByTestId('receivable-balances-count')).toHaveCount(0);
        await expect(page.getByTestId('toast-box').locator('.toast-view')).toHaveCount(0);
    });
});
