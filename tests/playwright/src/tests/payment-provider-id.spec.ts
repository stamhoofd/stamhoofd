// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { BalanceItemFactory, BalanceItemPayment, CachedBalance, MemberFactory, MolliePayment, OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    appToUri,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    PaymentType,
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
        if (organizationId) {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        } else {
            window.localStorage.setItem('token-platform', tokenString);
        }
    }, { organizationId, tokenString });
}

test.describe('Provider id on the payment view @payment-provider-id', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    async function createOrganization(name: string): Promise<Organization> {
        const organization = await new OrganizationFactory({
            name,
            packages: [STPackageBundle.Members],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        return organization;
    }

    async function createPaidPayment({ organization, description, method, provider, memberId = null }: {
        organization: Organization;
        description: string;
        method: PaymentMethod;
        provider: PaymentProvider | null;
        memberId?: string | null;
    }) {
        const price = 40_0000;
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            memberId,
            name: description,
            amount: 1,
            // Half of it is still due, so a member shows up in the outstanding balances
            unitPrice: memberId ? price * 2 : price,
            pricePaid: price,
        }).create();

        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = method;
        payment.provider = provider;
        payment.status = PaymentStatus.Succeeded;
        payment.type = PaymentType.Payment;
        payment.price = price;
        payment.paidAt = new Date();
        await payment.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.organizationId = organization.id;
        balanceItemPayment.price = price;
        await balanceItemPayment.save();

        return payment;
    }

    async function createMollieLink(payment: Payment) {
        const link = new MolliePayment();
        link.paymentId = payment.id;
        link.mollieId = 'tr_test' + payment.id.substring(0, 8);
        await link.save();
        return link;
    }

    async function loginAsAdmin(page: Page, organization: Organization) {
        const admin = await new UserFactory({
            email: `admin-provider-id-${WorkerData.id}-${Date.now()}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        await loginAs({ page, user: admin });
    }

    /**
     * Opens the payment with the given description from the payments table.
     */
    async function openPayment(page: Page, organization: Organization, description: string) {
        await loginAsAdmin(page, organization);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/boekhouding/betalingen`);

        // Wait for the row with data: the loading rows that come first ignore clicks
        await new TableHelper(page).getRow(description).click();
        return page.getByTestId('payment-view');
    }

    test('an admin sees the Mollie id of an online payment and can copy it', async ({ page }) => {
        const organization = await createOrganization(`ProviderId${WorkerData.id}`);
        const payment = await createPaidPayment({
            organization,
            description: 'Kamp Eva',
            method: PaymentMethod.Bancontact,
            provider: PaymentProvider.Mollie,
        });

        const link = await createMollieLink(payment);

        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        const view = await openPayment(page, organization, 'Kamp Eva');

        const row = view.getByTestId('provider-payment-id');
        await expect(row).toContainText('ID bij Mollie');
        await expect(row).toContainText(link.mollieId);

        await row.getByText(link.mollieId).click();
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(link.mollieId);
    });

    test('the Mollie id is also shown when the payment is opened from the balance of a member', async ({ page }) => {
        const organization = await createOrganization(`ProviderIdBalance${WorkerData.id}`);
        const member = await new MemberFactory({ organization, firstName: 'Eva', lastName: 'Balans' }).create();
        const payment = await createPaidPayment({
            organization,
            description: 'Kamp Eva',
            method: PaymentMethod.Bancontact,
            provider: PaymentProvider.Mollie,
            memberId: member.id,
        });
        const link = await createMollieLink(payment);
        await CachedBalance.updateForObjects(organization.id, [member.id], ReceivableBalanceType.member);

        await loginAsAdmin(page, organization);
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/boekhouding/openstaande-bedragen`);

        const table = new TableHelper(page);
        await table.waitForFirstRow();
        await table.getRow('Eva Balans').click();
        await page.getByText('Bancontact').click();

        const view = page.getByTestId('payment-view');
        await expect(view.getByTestId('provider-payment-id')).toContainText(link.mollieId);
    });

    test('a transfer has no provider id', async ({ page }) => {
        const organization = await createOrganization(`ProviderIdTransfer${WorkerData.id}`);
        await createPaidPayment({
            organization,
            description: 'Kamp Marie',
            method: PaymentMethod.Transfer,
            provider: null,
        });

        const view = await openPayment(page, organization, 'Kamp Marie');

        // The view is open, without the row
        await expect(view.getByText('Kamp Marie')).toBeVisible();
        await expect(view.getByTestId('provider-payment-id')).toHaveCount(0);
    });
});
