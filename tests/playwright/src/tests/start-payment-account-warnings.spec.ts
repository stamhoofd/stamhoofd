// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { StripeMocker } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { OrganizationFactory, StripeAccount, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    MollieOnboarding,
    MollieStatus,
    Permissions,
    Token as TokenStruct,
    Version,
} from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { WorkerData } from '../helpers/worker/WorkerData.js';

async function loginAs({ page, user }: { page: Page; user: User }) {
    const token = await SessionService.createSession(user);
    const tokenString = JSON.stringify(new TokenStruct(token).encode({ version: Version }));

    await page.addInitScript(
        ({ tokenString }) => {
            window.localStorage.removeItem('user-platform');
            window.localStorage.setItem('token-platform', tokenString);
        },
        { tokenString },
    );
}

test.describe('Payment account warnings on Start', () => {
    const domain = WorkerData.urls.dashboard;
    // Stripe stops the account when its requirements are not met by this date
    const deadline = Math.floor(new Date(2030, 0, 15).getTime() / 1000);

    let stripeMocker: StripeMocker;
    let organization: Organization;
    let stripeAccountId: string;

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'platform');
    });

    test.beforeEach(async () => {
        stripeMocker = new StripeMocker();
        stripeMocker.start();

        organization = await new OrganizationFactory({}).create();
        organization.privateMeta.mollieOnboarding = MollieOnboarding.create({
            canReceivePayments: false,
            canReceiveSettlements: false,
            status: MollieStatus.NeedsData,
        });
        await organization.save();

        const account = await stripeMocker.createStripeAccount(organization.id);
        stripeAccountId = account.id;
        account.meta.requirements.current_deadline = deadline;
        await account.save();
        stripeMocker.accountChanges.set(account.accountId, {
            requirements: { current_deadline: deadline },
        });
    });

    test.afterEach(() => {
        stripeMocker.stop();
    });

    async function openStart(page: Page, level: PermissionLevel) {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level }),
        }).create();
        await loginAs({ page, user });

        await page.goto(domain + '/beheerders/' + organization.uri + '/start');
        await expect(page.getByTestId('organization-name')).toBeVisible();
    }

    test('A full administrator sees the Stripe and Mollie problems and can open the payment accounts', async ({
        page,
    }) => {
        await openStart(page, PermissionLevel.Full);
        const start = page.getByTestId('dashboard-start-view');

        await expect(
            start.getByText('Je kan nog geen online betalingen ontvangen via Mollie'),
        ).toBeVisible();
        const stripeWarning = start.getByText('Breng je gegevens bij Stripe in orde');
        await expect(stripeWarning).toBeVisible();

        // Opening Start only reads the stored accounts
        await page.waitForLoadState('networkidle');
        expect(stripeMocker.accountRetrievals).toBe(0);

        await stripeWarning.click();
        await expect(page).toHaveURL(/\/start\/betaal-accounts$/);
        await expect(page.getByRole('heading', { name: 'Betaalaccounts' }).first()).toBeVisible();

        await test.step('the warning disappears from Start once the account is fixed', async () => {
            // The payment accounts refresh the account when they open
            await expect.poll(() => stripeMocker.accountRetrievals).toBe(1);
            await page.waitForLoadState('networkidle');

            // The webhook of Stripe stores the fixed account
            const account = (await StripeAccount.getByID(stripeAccountId))!;
            stripeMocker.accountChanges.delete(account.accountId);
            account.meta.requirements.current_deadline = null;
            await account.save();

            await page.locator('[data-testid="close-button"]:visible').click();
            await expect(stripeWarning).toHaveCount(0);
        });
    });

    test('Coming back from Stripe on the payment accounts opened from Start refreshes the account', async ({
        page,
    }) => {
        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        await loginAs({ page, user });

        const account = (await StripeAccount.getByID(stripeAccountId))!;
        account.refreshedAt = new Date();
        account.sentToStripeAt = new Date();
        await account.save();

        await page.goto(domain + '/beheerders/' + organization.uri + '/start/betaal-accounts');

        await expect(page.getByRole('heading', { name: 'Betaalaccounts' }).first()).toBeVisible();
        await expect.poll(() => stripeMocker.accountRetrievals).toBeGreaterThanOrEqual(1);
    });

    test('Other administrators are asked to tell a full administrator about the problems', async ({
        page,
    }) => {
        await openStart(page, PermissionLevel.Read);
        const start = page.getByTestId('dashboard-start-view');

        await page.waitForLoadState('networkidle');
        const warnings = start.locator('.warning-box, .error-box');
        await expect(warnings).toHaveCount(2);
        await expect(warnings.filter({ hasText: 'De gegevens bij Stripe moeten in orde zijn' })).toContainText('Vraag een hoofdbeheerder');
        await expect(warnings.filter({ hasText: 'via Mollie' })).toContainText('Vraag een hoofdbeheerder');

        // The payment accounts cannot be opened through the url either
        await page.goto(domain + '/beheerders/' + organization.uri + '/start/betaal-accounts');
        await expect(page.getByTestId('organization-name')).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(page.getByRole('heading', { name: 'Betaalaccounts' })).toHaveCount(0);
    });
});
