// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { MFATestHelper } from '@stamhoofd/backend/tests/helpers';
import { AuditLog, BalanceItemFactory, CachedBalance, MemberFactory, MFATOTP, OrganizationFactory, User, UserFactory } from '@stamhoofd/models';
import { AuditLogType, Permissions, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { chooseViewAction } from '../helpers/page/chooseViewAction.js';
import { TableHelper, WorkerData } from '../helpers/index.js';

/**
 * The accounts overview of the administration portal, where full platform administrators look up
 * accounts, reset their two-factor authentication and delete them.
 */

function randomEmail(prefix: string) {
    return prefix + '-' + Math.floor(Math.random() * 1_000_000_000) + '@example.com';
}

/**
 * Sign in with a session that recently proved who the user is, so the sensitive actions don't
 * ask to confirm the identity again (that flow is covered by two-factor-reauthenticate.spec.ts).
 */
async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user, { authenticatedAt: new Date() });
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    await page.addInitScript(({ tokenString }) => {
        window.localStorage.removeItem('platform');
        window.localStorage.removeItem('user-platform');
        window.localStorage.setItem('token-platform', tokenString);
    }, { tokenString });
}

async function openAccounts(page: Page) {
    await page.goto(WorkerData.urls.dashboard + '/platform');

    const moreButton = page.getByTestId('tab-button').filter({ hasText: 'Meer' });
    await moreButton.click({ timeout: 30_000 });
    await page.locator('.st-view').last().getByRole('button', { name: 'Accounts' }).click();
}

async function openAccount(page: Page, email: string) {
    await page.locator('input[name="search"]').fill(email);

    const table = new TableHelper(page);
    await table.getRow(email).click({ timeout: 10_000 });
}

/**
 * The dialog is matched on its text: while one confirmation closes, the next one is already there.
 */
async function confirm(page: Page, dialogText: string, buttonName: string) {
    await page.getByTestId('centered-message').filter({ hasText: dialogText }).getByRole('button', { name: buttonName }).click();
}

test.describe('Accounts in the administration portal @user-accounts', () => {
    let admin: User;

    test.beforeAll(async () => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
        TestUtils.setPermanentEnvironment('singleOrganization', undefined);

        admin = await new UserFactory({
            email: randomEmail('accounts-admin'),
            firstName: 'Hoofd',
            lastName: 'Beheerder',
            globalPermissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
    });

    test.afterAll(async () => {
        await WorkerData.resetDatabase();
    });

    test('an administrator looks up an account and resets its two-factor authentication', async ({ page }) => {
        const user = await new UserFactory({
            email: randomEmail('locked-out'),
            firstName: 'Lotte',
            lastName: 'Zonder Telefoon',
        }).create();
        await new MemberFactory({ user, firstName: 'Kind', lastName: 'Zonder Telefoon' }).create();
        await MFATestHelper.addConfirmedTOTP(user);

        await loginAs({ page, user: admin });
        await openAccounts(page);
        await openAccount(page, user.email);

        await expect(page.locator('main h1').filter({ hasText: 'Lotte Zonder Telefoon' })).toBeVisible();
        await expect(page.getByText('Kind Zonder Telefoon')).toBeVisible();
        await expect(page.getByTestId('two-factor-status')).toHaveText('Ingeschakeld');

        // Two confirmations: the second one asks whether the identity was checked
        await chooseViewAction(page, 'Tweestapsverificatie wissen');
        await confirm(page, 'Tweestapsverificatie van Lotte Zonder Telefoon wissen?', 'Wissen');
        await confirm(page, 'Heb je de identiteit van deze persoon gecontroleerd?', 'Ja, wissen');

        await expect(page.getByTestId('two-factor-status')).toHaveText('Uitgeschakeld');

        // There is nothing left to reset
        await page.getByTestId('view-actions-more').filter({ visible: true }).last().click();
        await expect(page.getByTestId('context-menu-item-title').filter({ hasText: 'Account verwijderen' })).toBeVisible();
        await expect(page.getByTestId('context-menu-item-title').filter({ hasText: 'Tweestapsverificatie wissen' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('context-menu-item-title')).toHaveCount(0);

        expect(await MFATOTP.getForUser(user.id)).toHaveLength(0);

        // The members of the account open their own view
        await page.getByTestId('open-member-button').click();
        await expect(page.locator('main h1').filter({ hasText: 'Kind' })).toBeVisible();

        const logs = await AuditLog.select()
            .where('objectId', user.id)
            .where('type', AuditLogType.UserTwoFactorReset)
            .fetch();
        expect(logs).toHaveLength(1);
        expect(logs[0].userId).toBe(admin.id);
    });

    test('an administrator deletes an account with an outstanding balance', async ({ page }) => {
        const user = await new UserFactory({
            email: randomEmail('to-delete'),
            firstName: 'Tijdelijk',
            lastName: 'Account',
        }).create();
        const organization = await new OrganizationFactory({}).create();
        await new BalanceItemFactory({
            organizationId: organization.id,
            userId: user.id,
            amount: 1,
            unitPrice: 45_0000,
        }).create();
        await CachedBalance.updateForUsers(organization.id, [user.id]);

        await loginAs({ page, user: admin });
        await openAccounts(page);
        await openAccount(page, user.email);

        await chooseViewAction(page, 'Account verwijderen');
        await expect(page.getByTestId('centered-message').filter({ hasText: 'Tijdelijk Account' })).toContainText('openstaand bedrag van € 45');
        await confirm(page, 'Tijdelijk Account', 'Ja, verwijderen');

        const table = new TableHelper(page);
        await expect(table.getRow(user.email)).toHaveCount(0);
        expect(await User.getByID(user.id)).toBeUndefined();
    });

    test('an administrator without full access does not see the accounts', async ({ page }) => {
        const limitedAdmin = await new UserFactory({
            email: randomEmail('limited-admin'),
            globalPermissions: Permissions.create({ level: PermissionLevel.Read }),
        }).create();

        await loginAs({ page, user: limitedAdmin });
        await page.goto(WorkerData.urls.dashboard + '/platform');

        const moreButton = page.getByTestId('tab-button').filter({ hasText: 'Meer' });
        await moreButton.click({ timeout: 30_000 });

        const menu = page.locator('.st-view').last();
        await expect(menu.getByRole('button', { name: 'Webshops' })).toBeVisible();
        await expect(menu.getByRole('button', { name: 'Accounts' })).toHaveCount(0);
    });
});
