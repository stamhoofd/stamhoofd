// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { KboMocker, STPackageService, ViesMocker } from '@stamhoofd/backend/tests/helpers';
import type { Organization, User } from '@stamhoofd/models';
import { BalanceItemFactory, BalanceItemPayment, OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import { PaymentCustomer, PaymentMethod, PaymentStatus, PaymentType, PermissionRole, PermissionRoleDetailed, Permissions, STPackageBundle, Token as TokenStruct, Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { DashboardPage } from '../helpers/page/DashboardPage.js';
import { WorkerData } from '../helpers/worker/WorkerData.js';

test.describe('Access rights in the finances (organization mode)', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        await WorkerData.resetDatabase();
    });

    async function seed(accessRight: AccessRight) {
        const role = PermissionRoleDetailed.create({ name: 'Betalingen', accessRights: [accessRight] });
        const organization = await new OrganizationFactory({
            packages: [STPackageBundle.Webshops, STPackageBundle.Members],
            roles: [role],
        }).create();
        await STPackageService.updateOrganizationPackages(organization.id);

        // The outstanding balance is only shown for an organization that has to be paid
        const sellingOrganization = await new OrganizationFactory({}).create();
        await new BalanceItemFactory({
            organizationId: sellingOrganization.id,
            payingOrganizationId: organization.id,
            name: 'Licentie',
            amount: 1,
            unitPrice: 25_0000,
        }).create();

        const user = await new UserFactory({
            organization,
            permissions: Permissions.create({
                roles: [PermissionRole.create({ id: role.id, name: role.name })],
            }),
        }).create();

        return { organization, user };
    }

    async function createPendingTransfer(organization: Organization) {
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            name: 'Lidgeld',
            amount: 1,
            unitPrice: 40_0000,
            pricePending: 40_0000,
        }).create();

        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Pending;
        payment.type = PaymentType.Payment;
        payment.price = 40_0000;
        payment.customer = PaymentCustomer.create({ firstName: 'Jan', lastName: 'Janssens' });
        await payment.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.organizationId = organization.id;
        balanceItemPayment.price = 40_0000;
        await balanceItemPayment.save();
    }

    async function openFinances(page: Page, { organization, user }: { organization: Organization; user: User }) {
        const token = new TokenStruct(await SessionService.createSession(user));
        await page.addInitScript(
            ({ organizationId, tokenString }) => window.localStorage.setItem('token-' + organizationId, tokenString),
            { organizationId: organization.id, tokenString: JSON.stringify(token.encode({ version: Version })) },
        );
        await page.goto(new DashboardPage(page).getOrganizationDashboardUrl(organization.uri) + '/boekhouding');
    }

    function heading(page: Page, name: string) {
        return page.getByRole('heading', { name, exact: true });
    }

    test('an administrator who can only manage payments opens the transfers, without loading the outstanding balance', async ({ page }) => {
        const seeded = await seed(AccessRight.OrganizationManagePayments);
        await createPendingTransfer(seeded.organization);

        const balanceRequests: string[] = [];
        page.on('request', (request) => {
            if (request.url().includes('/organization/payable-balance/detailed')) {
                balanceRequests.push(request.url());
            }
        });

        await openFinances(page, seeded);
        await expect(heading(page, 'Overschrijvingen controleren')).toBeVisible();
        await expect(heading(page, 'Aanrekeningen')).toHaveCount(0);
        await expect(heading(page, 'Openstaand bedrag')).toHaveCount(0);

        await heading(page, 'Overschrijvingen controleren').click();
        await expect(page).toHaveURL(/\/overschrijvingen/);
        await expect(page.getByText('Jan Janssens').first()).toBeVisible();
        expect(balanceRequests).toEqual([]);
    });

    test('an administrator who can only manage payments looks up the company of a customer', async ({ page }) => {
        const kbo = new KboMocker();
        const vies = new ViesMocker();
        // VIES answers are cached between tests, so use a number that no other test uses
        kbo.companies.set('0428759497', { legalFormCode: '017', names: { nl: 'Ruimtereis' }, hasVATNumber: true });
        vies.validNumbers.add('0428759497');
        kbo.start();
        vies.start();

        try {
            const seeded = await seed(AccessRight.OrganizationManagePayments);
            await createPendingTransfer(seeded.organization);
            await openFinances(page, seeded);
            await heading(page, 'Overschrijvingen controleren').click();
            await page.getByText('Jan Janssens').first().click();
            await page.getByTestId('payment-view').getByRole('button', { name: 'Bewerken' }).click();

            const view = page.getByTestId('edit-payment-view');
            await expect(view.getByRole('radio', { name: 'Jan Janssens' })).toBeChecked();
            await view.getByText('Andere', { exact: true }).click();
            await view.getByText('Bedrijf of organisatie').click();
            await view.getByRole('textbox', { name: 'Ondernemingsnummer' }).pressSequentially('0428759497', { delay: 30 });
            await expect(view.getByPlaceholder('bv. Ruimtereis')).toHaveValue('Ruimtereis');
            await view.getByRole('button', { name: 'Opslaan' }).click();
            await expect(view).toHaveCount(0);

            const [payment] = await Payment.where({ organizationId: seeded.organization.id });
            expect(payment.customer?.company).toMatchObject({ name: 'Ruimtereis', companyNumber: '0428759497', VATNumber: 'BE0428759497' });
        } finally {
            kbo.stop();
            vies.stop();
        }
    });

    test('a finance director sees all finances, with the outstanding balance', async ({ page }) => {
        await openFinances(page, await seed(AccessRight.OrganizationFinanceDirector));

        await expect(heading(page, 'Overschrijvingen controleren')).toBeVisible();
        await expect(heading(page, 'Aanrekeningen')).toBeVisible();
        await expect(heading(page, 'Openstaand bedrag')).toBeVisible();
    });

    test('the outstanding balance follows an access right that changes while the page is open', async ({ page }) => {
        const seeded = await seed(AccessRight.OrganizationManagePayments);
        await page.clock.install();
        await page.clock.resume();
        await openFinances(page, seeded);
        await expect(heading(page, 'Overschrijvingen controleren')).toBeVisible();
        await expect(heading(page, 'Openstaand bedrag')).toHaveCount(0);

        const changeAccessRight = async (accessRight: AccessRight) => {
            await seeded.organization.refresh();
            seeded.organization.privateMeta.roles[0].accessRights = [accessRight];
            await seeded.organization.save();

            // Going back to a tab after more than 5 minutes refreshes the permissions
            await page.clock.fastForward(6 * 60_000);
            await page.clock.resume();
            await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        };

        await changeAccessRight(AccessRight.OrganizationFinanceDirector);
        await expect(heading(page, 'Openstaand bedrag')).toBeVisible();

        await changeAccessRight(AccessRight.OrganizationManagePayments);
        await expect(heading(page, 'Openstaand bedrag')).toHaveCount(0);
        await expect(heading(page, 'Overschrijvingen controleren')).toBeVisible();
    });
});
