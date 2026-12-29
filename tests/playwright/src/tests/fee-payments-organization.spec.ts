// test should always be imported first
import { setup, test } from '../test-fixtures/base.js';
setup();

// other imports
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { SessionService } from '@stamhoofd/backend/services/SessionService';
import { STPackageService } from '@stamhoofd/backend/tests/helpers';
import type { Organization } from '@stamhoofd/models';
import { BalanceItem, BalanceItemPayment, Invoice, InvoicedBalanceItem, OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import { appToUri, BalanceItemRelation, BalanceItemRelationType, BalanceItemStatus, BalanceItemType, Company, File, InvoicedBalanceItem as InvoicedBalanceItemStruct, PaymentCustomer, PaymentMethod, PaymentProvider, PaymentStatus, Permissions, STPackageBundle, Token as TokenStruct, TranslatedString, VATSubtotal, Version } from '@stamhoofd/structures';
import { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { WorkerData } from '../helpers/index.js';

test.describe('Payments behind service and transaction fees', () => {
    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
    });

    test.afterEach(async () => {
        // Restricts the deletion of balance items
        await ApplicationFee.delete();
        await WorkerData.resetDatabase();
    });

    async function createCustomerPayment(organization: Organization, firstName: string, data: Partial<Payment>) {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Succeeded;
        payment.customer = PaymentCustomer.create({ firstName, lastName: 'Peeters' });
        Object.assign(payment, data);
        payment.paidAt = payment.createdAt;
        await payment.save();
        return payment;
    }

    async function createFeeItem(seller: Organization, organization: Organization, data: Partial<BalanceItem>) {
        const item = new BalanceItem();
        item.organizationId = seller.id;
        item.payingOrganizationId = organization.id;
        item.VATPercentage = 21;
        item.quantity = 1;
        Object.assign(item, data);
        await item.save();
        return item;
    }

    async function seed({ paidFees = 7800, feePrice = 7800 } = {}) {
        const runId = `${WorkerData.id}-${Date.now()}`;
        const seller = await new OrganizationFactory({ name: 'Ledenplatform', uri: `seller-${runId}` }).create();
        seller.meta.invoicesEnabled = true;
        await seller.save();

        const organization = await new OrganizationFactory({ name: 'Theater De Coulissen', uri: `fees-${runId}`, packages: [STPackageBundle.Members] }).create();
        organization.meta.companies = [Company.create({ name: organization.name, address: organization.address })];
        await organization.save();
        await STPackageService.updateOrganizationPackages(organization.id);

        const user = await new UserFactory({
            email: `fees-${runId}@test.be`,
            organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();

        // Charged afterwards: still open, excluding VAT
        const createdAt = new Date(Date.UTC(2026, 11, 14, 11));
        for (const [firstName, price, fee] of [['Lotte', 45_0000, 9000], ['Jonas', 30_0000, 6000]] as const) {
            await createCustomerPayment(organization, firstName, { createdAt, price, serviceFeeManual: fee, serviceFeeManualCharged: fee });
        }
        await createFeeItem(seller, organization, {
            type: BalanceItemType.ServiceFee,
            unitPrice: 1_5000,
            VATIncluded: false,
            status: BalanceItemStatus.Due,
            startDate: new Date(Date.UTC(2026, 11, 13, 23)),
            endDate: new Date(Date.UTC(2026, 11, 14, 22, 59, 59)),
        });

        // Charged more than the fees we can find
        await createCustomerPayment(organization, 'Milan', { createdAt: new Date(Date.UTC(2026, 11, 7, 11)), price: 20_0000, serviceFeeManual: 4000, serviceFeeManualCharged: 4000 });
        await createFeeItem(seller, organization, {
            type: BalanceItemType.ServiceFee,
            unitPrice: 7000,
            VATIncluded: false,
            status: BalanceItemStatus.Due,
            startDate: new Date(Date.UTC(2026, 11, 6, 23)),
            endDate: new Date(Date.UTC(2026, 11, 7, 22, 59, 59)),
        });

        // Deducted from a payout: already paid and invoiced, including VAT
        const day = new Date(Date.UTC(2026, 11, 10));
        const occurredAt = new Date(Date.UTC(2026, 11, 10, 15));
        const feeItem = await createFeeItem(seller, organization, {
            type: BalanceItemType.TransferFee,
            unitPrice: feePrice,
            VATIncluded: true,
            status: BalanceItemStatus.Hidden,
            startDate: day,
            endDate: new Date(Date.UTC(2026, 11, 10, 23, 59, 59)),
            description: 'Ingehouden via Stripe op 10 december 2026 (UTC)',
            relations: new Map([[BalanceItemRelationType.PaymentProvider, BalanceItemRelation.create({ id: PaymentProvider.Stripe, name: new TranslatedString('Stripe') })]]),
        });
        for (const [firstName, price, amount] of [['Emma', 60_0000, 4400], ['Noor', 12_0000, 3400]] as const) {
            const payment = await createCustomerPayment(organization, firstName, { createdAt: occurredAt, price, method: PaymentMethod.Bancontact, provider: PaymentProvider.Stripe });
            const fee = new ApplicationFee();
            fee.externalId = 'fee-' + payment.id;
            fee.type = ApplicationFeeType.Transfer;
            fee.amount = amount;
            fee.organizationId = seller.id;
            fee.payingOrganizationId = organization.id;
            fee.payingPaymentId = payment.id;
            fee.balanceItemId = feeItem.id;
            fee.occurredAt = occurredAt;
            await fee.save();
        }

        const file = new File({ id: 'invoice', server: 'https://files.example.com', path: 'invoice.pdf', size: 1000 });
        const customer = PaymentCustomer.create({ company: organization.meta.companies[0] });
        const invoice = new Invoice();
        invoice.organizationId = seller.id;
        invoice.payingOrganizationId = organization.id;
        invoice.customer = customer;
        invoice.seller = Company.create({ name: seller.name });
        invoice.number = '2026-00123';
        invoice.invoicedAt = new Date(Date.UTC(2026, 11, 11, 9));
        invoice.pdf = file;
        invoice.VATTotal = [VATSubtotal.create({ VATPercentage: 21, taxablePrice: 6400, VAT: 1400 })];
        invoice.VATTotalAmount = 1400;
        invoice.totalWithoutVAT = 6400;
        invoice.totalWithVAT = 7800;
        await invoice.save();

        const invoicedItem = new InvoicedBalanceItem();
        Object.assign(invoicedItem, { ...InvoicedBalanceItemStruct.createFor(feeItem.getStructure(), 7800) });
        invoicedItem.organizationId = seller.id;
        invoicedItem.invoiceId = invoice.id;
        await invoicedItem.save();

        // Invoices can have a separate line for a rounding difference, which covers nothing
        const roundingItem = new InvoicedBalanceItem();
        Object.assign(roundingItem, { ...InvoicedBalanceItemStruct.create({ balanceItemId: feeItem.id, type: feeItem.type, name: invoicedItem.name, description: 'Afronding', VATPercentage: 21, balanceInvoicedAmount: 0, unitPrice: 200 }) });
        roundingItem.organizationId = seller.id;
        roundingItem.invoiceId = invoice.id;
        await roundingItem.save();

        const feePayment = new Payment();
        feePayment.organizationId = seller.id;
        feePayment.payingOrganizationId = organization.id;
        feePayment.customer = customer;
        feePayment.method = PaymentMethod.AccountDeductions;
        feePayment.provider = PaymentProvider.Stripe;
        feePayment.status = PaymentStatus.Succeeded;
        feePayment.price = paidFees;
        feePayment.paidAt = day;
        feePayment.invoiceId = invoice.id;
        await feePayment.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.organizationId = seller.id;
        balanceItemPayment.balanceItemId = feeItem.id;
        balanceItemPayment.paymentId = feePayment.id;
        balanceItemPayment.price = paidFees;
        await balanceItemPayment.save();

        const token = await SessionService.createSession(user);
        return { organization, tokenString: JSON.stringify(new TokenStruct(token).encode({ version: Version })) };
    }

    async function openFinances(page: Page, options: Parameters<typeof seed>[0] = {}) {
        const { organization, tokenString } = await seed(options);
        await page.addInitScript(({ organizationId, tokenString }) => {
            window.localStorage.setItem('token-' + organizationId, tokenString);
        }, { organizationId: organization.id, tokenString });
        await page.goto(`${WorkerData.urls.dashboard}/${appToUri('dashboard')}/${organization.uri}/boekhouding`);
    }

    const feeRows = (page: Page) => page.getByTestId('balance-item-fee');

    test('opens the payments of service fees in the outstanding balance', async ({ page }) => {
        await openFinances(page);
        await page.getByRole('heading', { name: 'Openstaand bedrag' }).click();
        await page.getByRole('button', { name: /Servicekosten op 14 december 2026/ }).click();

        await expect(page.getByText(/Excl\. btw \(€\s1,82 incl\. btw\)/)).toBeVisible();
        await expect(page.getByText(/tellen samen op tot/)).toHaveCount(0);
        await expect(feeRows(page)).toHaveCount(2);

        const row = feeRows(page).filter({ hasText: 'Lotte Peeters' });
        await expect(row).toContainText(/€\s0,90/);
        await expect(row).toContainText(/Betaling van €\s45/);
        await row.click();
        await expect(page.getByTestId('payment-view')).toContainText('Lotte Peeters');
    });

    test('says so when the payments do not add up to the charged fees', async ({ page }) => {
        await openFinances(page);
        await page.getByRole('heading', { name: 'Openstaand bedrag' }).click();
        await page.getByRole('button', { name: /Servicekosten op 7 december 2026/ }).click();

        await expect(page.getByText(/tellen samen op tot €\s0,40, maar er is €\s0,70 aangerekend/)).toBeVisible();
        await expect(feeRows(page)).toHaveCount(1);
    });

    test('can try again when loading failed', async ({ page }) => {
        await openFinances(page);
        await page.route('**/billing/fees/*', route => route.fulfill({ status: 502, body: '' }));
        await page.getByRole('heading', { name: 'Openstaand bedrag' }).click();
        await page.getByRole('button', { name: /Servicekosten op 14 december 2026/ }).click();
        await expect(page.getByText('We konden de betalingen niet laden')).toBeVisible();
        const retry = page.getByRole('button', { name: 'Opnieuw proberen' });
        await expect(retry).toBeVisible();

        await page.unroute('**/billing/fees/*');
        await retry.click();
        await expect(feeRows(page)).toHaveCount(2);
        await expect(retry).toHaveCount(0);
    });

    test('opens the payments of transaction fees from an invoice', async ({ page }) => {
        await openFinances(page);
        await page.getByRole('heading', { name: 'Facturen en betaalinstellingen' }).click();
        await page.getByRole('heading', { name: 'Facturen', exact: true }).click();
        // Downloading does not open the invoice
        await page.getByTestId('invoice-row').getByRole('button', { name: 'Downloaden' }).click();
        await expect(page.getByText('Factuurnummer')).toHaveCount(0);

        await page.getByTestId('invoice-row').click();
        await expect(page.getByText('Factuurnummer')).toBeVisible();

        const feeItem = page.getByRole('button', { name: /Transactiekosten op 10 december 2026/ });
        await feeItem.filter({ hasText: 'Afronding' }).click();
        await expect(page.getByText(/Incl\. btw \(€\s0,64 excl\. btw\)/)).toBeVisible();
        await expect(feeRows(page)).toHaveCount(2);
        await expect(feeRows(page).filter({ hasText: 'Emma Peeters' })).toContainText(/€\s0,44/);
        await expect(feeRows(page).filter({ hasText: 'Noor Peeters' })).toContainText(/€\s0,34/);
        await expect(page.getByText(/Deze factuur dekt/)).toHaveCount(0);
    });

    async function openFeesFromPayment(page: Page, options: Parameters<typeof seed>[0]) {
        await openFinances(page, options);
        await page.getByRole('heading', { name: 'Facturen en betaalinstellingen' }).click();
        await page.getByRole('button', { name: /^Betalingen Een overzicht/ }).click();
        await page.getByRole('heading', { name: 'Afhouding van je balans' }).click();
        await page.getByTestId('payment-view').getByRole('button', { name: /Transactiekosten op 10 december 2026/ }).click();
        await expect(feeRows(page)).toHaveCount(2);
    }

    test('opens the payments of transaction fees from a payment that covers a part of them', async ({ page }) => {
        await openFeesFromPayment(page, { paidFees: 5000 });
        await expect(page.getByText(/Deze betaling dekt €\s0,50 van de €\s0,78/)).toBeVisible();
    });

    test('mentions a correction when a payment covers more than the fees', async ({ page }) => {
        await openFeesFromPayment(page, { feePrice: 5000 });
        await expect(page.getByText(/Deze betaling dekt €\s0,78, maar de kosten zijn achteraf gecorrigeerd naar €\s0,50/)).toBeVisible();
        await expect(page.getByText(/tellen samen op tot/)).toHaveCount(0);
    });

    test('mentions a correction when the opened payment is a refund', async ({ page }) => {
        await openFeesFromPayment(page, { feePrice: 5000, paidFees: -5000 });
        await expect(page.getByText(/Dit is een correctie van €\s0,50/)).toBeVisible();
        await expect(page.getByText(/tellen samen op tot/)).toHaveCount(0);
    });
});
