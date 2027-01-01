// test should always be imported first
import { test, setup } from '../test-fixtures/organization.js';
setup();

// other imports
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { CreditPaymentService } from '@stamhoofd/backend/services/CreditPaymentService';
import { PaymentService } from '@stamhoofd/backend/services/PaymentService';
import { MollieMocker, STPackageService, ViesMocker } from '@stamhoofd/backend/tests/helpers';
import { BalanceItemFactory, BalanceItemPayment, Invoice, Organization, Payment, STPackageFactory } from '@stamhoofd/models';
import { BalanceItemType, Company, PaymentMethod, PaymentStatus, STPackageBundle, TransferSettings } from '@stamhoofd/structures';
import { CREDITS_FEATURE_FLAG } from '@stamhoofd/structures/billing/CreditBalance.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { initMembershipOrganization } from '../init/initMembershipOrganization.js';
import { TestBilling, WorkerData } from '../helpers/index.js';

/**
 * Paying Stamhoofd with a purchase order, via transfer and with credits
 */
test.describe('Credits and purchase orders', () => {
    let seller: Organization;
    let organization: Organization;
    const mollieMocker = new MollieMocker();
    const viesMocker = new ViesMocker();

    test.beforeAll(() => {
        TestUtils.setPermanentEnvironment('userMode', 'organization');
        mollieMocker.start();
        viesMocker.validNumbers.add('0123456749');
        viesMocker.start();
    });

    test.afterAll(() => {
        viesMocker.stop();
        mollieMocker.stop();
    });

    test.beforeEach(async () => {
        seller = await initMembershipOrganization();
        seller.meta.invoicesEnabled = true;
        seller.meta.companies = [Company.create({ name: 'Stamhoofd', companyNumber: '0700000000', VATNumber: 'BE0700000000', address: seller.address })];
        const configuration = seller.meta.registrationPaymentConfiguration;
        configuration.paymentMethods = [PaymentMethod.Transfer];
        configuration.enableMandates = false;
        configuration.enableCredits = true;
        configuration.transferSettings = TransferSettings.create({ iban: 'BE56587127952688', creditor: 'Stamhoofd' });
        await seller.save();
        await TestBilling.setupMembershipOrganization(mollieMocker);
        seller = await Organization.getByID(seller.id, true);
        seller.meta.registrationPaymentConfiguration.paymentMethods = [PaymentMethod.Bancontact, PaymentMethod.Transfer];
        seller.meta.registrationPaymentConfiguration.enableMandates = false;
        await seller.save();

        organization = await TestBilling.getPayingOrganization(WorkerData.user);
        organization.privateMeta.featureFlags = [CREDITS_FEATURE_FLAG];
        // Filled in again below, because another test removes the company number
        organization.meta.companies = [];
        await TestBilling.preparePayingOrganization(WorkerData.user, organization);

        // Without a package the dashboard only shows the onboarding view
        await new STPackageFactory({ organization, bundle: STPackageBundle.Members }).create();
        await STPackageService.updateOrganizationPackages(organization.id);
        organization = await Organization.getByID(organization.id, true);
    });

    test.afterEach(async () => {
        // Keep the worker organization and user (its auth token is reused)
        await WorkerData.databaseHelper.clearBilling();
    });

    async function createOutstandingBalance(price: number, type = BalanceItemType.ServiceFee) {
        const item = await new BalanceItemFactory({
            organizationId: seller.id,
            payingOrganizationId: organization.id,
            amount: 1,
            unitPrice: price,
            name: 'Ledenadministratie',
            type,
        }).create();
        item.VATPercentage = 21;
        item.VATIncluded = true;
        await item.save();
        return item;
    }

    async function gotoBilling(page: Page) {
        await page.goto(`${WorkerData.urls.dashboard}/beheerders/${organization.uri}/instellingen/betalingen`);
        await expect(page.getByTestId('credits-row')).toBeVisible();
    }

    /** Continues through the steps that are filled in already */
    async function gotoPaymentStep(page: Page) {
        const paymentStep = page.getByTestId('package-payment-step');
        const terms = page.getByText('Ik ga akkoord met de');
        await expect(async () => {
            if (!(await paymentStep.isVisible())) {
                if (await terms.isVisible() && !(await page.getByRole('checkbox').last().isChecked())) {
                    await terms.click({ position: { x: 5, y: 5 } });
                }
                await page.locator('[data-testid="save-button"]:visible').last().click({ timeout: 1000 });
            }
            await expect(paymentStep).toBeVisible({ timeout: 2000 });
        }).toPass();
        return paymentStep;
    }

    async function getLastInvoice() {
        return (await Invoice.select().where('payingOrganizationId', organization.id).orderBy('createdAt', 'DESC').fetch())[0];
    }

    async function receiveTransfer(invoice: Invoice) {
        const [payment] = await Payment.select().where('invoiceId', invoice.id).fetch();
        await PaymentService.handlePaymentStatusUpdate({ payment, organization: seller, status: PaymentStatus.Succeeded });
        // New credits also pay the outstanding amounts: wait until that is done
        await CreditPaymentService.runLocked(seller, organization, async () => {});
    }

    async function selectTransfer(page: Page) {
        await page.getByText('Via overschrijving').click();
    }

    async function requestProForma(page: Page) {
        const paymentStep = page.getByTestId('package-payment-step');
        await paymentStep.getByTestId('request-pro-forma').click();
        await paymentStep.getByRole('button', { name: 'Pro forma aanvragen' }).click();
        await expect(page.getByRole('heading', { name: /PRO-/, level: 1 })).toBeVisible();
    }

    async function enterPurchaseOrderNumber(page: Page, number: string) {
        await page.getByTestId('edit-purchase-order-number').click();
        const dialog = page.getByTestId('centered-message');
        await dialog.getByRole('textbox').fill(number);
        await dialog.getByRole('button', { name: 'Bestelbonnummer opslaan' }).click();
        await expect(dialog).toHaveCount(0);
        await expect(page.getByTestId('purchase-order-number')).toContainText(number);
    }

    /** Pays credits with a transfer that is already received */
    async function giveCredits(euro: number) {
        const purchase = await createOutstandingBalance(euro * 1_0000, BalanceItemType.CreditPurchase);
        const payment = new Payment();
        payment.organizationId = seller.id;
        payment.payingOrganizationId = organization.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Pending;
        payment.price = euro * 1_0000;
        await payment.save();
        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.organizationId = seller.id;
        balanceItemPayment.balanceItemId = purchase.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.price = euro * 1_0000;
        await balanceItemPayment.save();
        await PaymentService.handlePaymentStatusUpdate({ payment, organization: seller, status: PaymentStatus.Succeeded });
        // New credits also pay the outstanding amounts: wait until that is done
        await CreditPaymentService.runLocked(seller, organization, async () => {});
    }

    async function payOnline(page: Page, result: 'paid' | 'failed') {
        await page.route('https://molliecheckout/', route => route.fulfill({ contentType: 'text/html', body: '<html><body>Mollie</body></html>' }));
        const view = page.getByTestId('pay-pro-forma-view');
        await view.getByText('Bancontact').first().click();
        await view.getByRole('button', { name: 'Betalen' }).click();
        await page.waitForURL('https://molliecheckout/');
        const payment = mollieMocker.getLastPayment();
        if (result === 'paid') {
            await mollieMocker.succeedPayment(payment);
        } else {
            await mollieMocker.failPayment(payment);
        }
        await page.goto(payment.redirectUrl!);
    }

    test('buys credits with a purchase order and pays the next amount with them', async ({ page }) => {
        await gotoBilling(page);

        await test.step('buy credits', async () => {
            await page.getByTestId('credits-row').click();
            await expect(page.getByTestId('credits-balance')).toContainText('€ 0');
            await page.getByTestId('buy-credits').click();
            const input = page.getByTestId('credits-price').locator('input');
            await input.fill('250');
            await input.blur();
            await page.getByTestId('credit-purpose-Members').getByText('Ledenadministratie').click();
            await page.getByTestId('credit-purpose-Tickets').getByText('Ticketverkoop').click();
        });

        await test.step('request a pro forma invoice instead of paying', async () => {
            await gotoPaymentStep(page);
            await expect(page.getByTestId('request-pro-forma')).toBeVisible();
            await expect(page.getByTestId('package-payment-step')).toContainText('Vooraf betaald tegoed voor ticketverkoop en ledenadministratie');
            await expect(page.getByTestId('package-payment-step')).toContainText('€ 250 credits');
            await requestProForma(page);
            await expect(page.getByTestId('pro-forma-transfer-details')).toHaveCount(0);
            // Going back could request it a second time
            await expect(page.getByRole('button', { name: 'Terug' })).toHaveCount(0);
            expect(await getLastInvoice()).toBeUndefined();
            await page.getByTestId('done').click();
            await expect(page.getByTestId('pro-forma-view')).toHaveCount(0);
        });

        await test.step('enter the purchase order number later', async () => {
            await gotoBilling(page);
            await page.getByTestId('pro-forma-row').click();
            await enterPurchaseOrderNumber(page, 'BB-2026-15');
            await gotoBilling(page);
            await page.getByTestId('pro-forma-row').click();
            await expect(page.getByTestId('purchase-order-number')).toContainText('BB-2026-15');
            await page.getByTestId('create-invoice').click();
            const invoiceView = page.getByTestId('unpaid-invoice-view');
            await expect(invoiceView.getByTestId('download-invoice')).toBeVisible();
            await expect(invoiceView).toContainText('BB-2026-15');

            const invoice = await getLastInvoice();
            expect(invoice.reference).toBe('BB-2026-15');
            expect(invoice.totalWithVAT).toBe(250_0000);
        });

        await test.step('the credits are available after the transfer', async () => {
            await receiveTransfer(await getLastInvoice());
            await createOutstandingBalance(60_0000);
            await gotoBilling(page);
            await expect(page.getByTestId('pro-forma-row')).toHaveCount(0);
            await page.getByTestId('credits-row').click();
            await expect(page.getByTestId('credits-balance')).toContainText('€ 250');
        });

        await test.step('the link in the email opens the credits', async () => {
            await page.goto(`${WorkerData.urls.dashboard}/beheerders/${organization.uri}/boekhouding/openstaand/${seller.uri}/credits`);
            await expect(page.getByTestId('credits-balance')).toContainText('€ 250');
        });

        await test.step('pay an outstanding amount with the credits', async () => {
            await gotoBilling(page);
            await page.locator('.style-price-big').first().click();
            const paymentStep = await gotoPaymentStep(page);
            await expect(paymentStep.getByTestId('use-credits')).toContainText('Daarmee is alles betaald');
            await paymentStep.getByTestId('save-button').click();
            await expect(page.getByTestId('payment-success-view')).toBeVisible();

            await gotoBilling(page);
            await page.getByTestId('credits-row').click();
            await expect(page.getByTestId('credits-balance')).toContainText('€ 190');
        });
    });

    test('pays an outstanding amount via transfer, right away or with a purchase order', async ({ page }) => {
        await createOutstandingBalance(60_0000);

        await test.step('request a pro forma invoice', async () => {
            await gotoBilling(page);
            await page.locator('.style-price-big').first().click();
            const paymentStep = await gotoPaymentStep(page);
            await expect(paymentStep).toBeVisible();
            await requestProForma(page);
            await gotoBilling(page);
            await expect(page.getByTestId('pro-forma-row')).toHaveCount(1);
        });

        await test.step('pay right away', async () => {
            await page.locator('.style-price-big').first().click();
            await page.getByRole('button', { name: 'Toch anders betalen' }).click();
            const paymentStep = await gotoPaymentStep(page);
            await selectTransfer(page);
            await paymentStep.getByTestId('save-button').click();
            const transferView = page.getByTestId('transfer-payment-view');
            await expect(transferView.getByTestId('download-pro-forma')).toBeVisible();
        });

        await test.step('the requested pro forma invoice is replaced by the one of the transfer', async () => {
            await gotoBilling(page);
            await expect(page.getByTestId('pro-forma-row')).toHaveCount(1);
            await expect(page.getByTestId('pro-forma-row')).toContainText('Wacht op betaling');
            // Not listed a second time as a payment
            await expect(page.getByRole('heading', { name: 'In verwerking' })).toHaveCount(0);
            await page.getByTestId('pro-forma-row').click();
            await expect(page.getByTestId('pro-forma-transfer-details')).toContainText('BE56');
            expect(await getLastInvoice()).toBeUndefined();
        });
    });

    test('pays an invoice online after a failed attempt', async ({ page }) => {
        await createOutstandingBalance(60_0000);
        await gotoBilling(page);
        await page.locator('.style-price-big').first().click();
        await gotoPaymentStep(page);
        await requestProForma(page);

        await test.step('the invoice requires a purchase order number', async () => {
            await expect(page.getByTestId('convert-pro-forma')).toContainText('Vul eerst je bestelbonnummer in');
            await enterPurchaseOrderNumber(page, 'BB-2026-17');
            await page.getByTestId('create-invoice').click();
            await expect(page.getByTestId('unpaid-invoice-view')).toContainText('BE56');
        });

        await test.step('a failed payment keeps the invoice open', async () => {
            await page.getByTestId('pay-invoice').click();
            await payOnline(page, 'failed');
            await gotoBilling(page);
            await expect(page.getByTestId('pro-forma-row')).toContainText('Wacht op betaling');
            await page.getByTestId('pro-forma-row').click();
            await expect(page.getByTestId('unpaid-invoice-view')).toContainText('BE56');
        });

        await test.step('pay again', async () => {
            await page.getByTestId('pay-invoice').click();
            await payOnline(page, 'paid');
            await gotoBilling(page);
            await expect(page.getByTestId('pro-forma-row')).toHaveCount(0);
        });
    });

    test('pays a pro forma invoice before getting the invoice', async ({ page }) => {
        await createOutstandingBalance(60_0000);
        await gotoBilling(page);
        await page.locator('.style-price-big').first().click();
        await gotoPaymentStep(page);
        await requestProForma(page);
        await enterPurchaseOrderNumber(page, 'BB-2026-16');
        await page.getByTestId('pay-pro-forma').click();
        await payOnline(page, 'paid');
        expect((await getLastInvoice()).reference).toBe('BB-2026-16');
    });

    test('does not offer a transfer or pro forma invoice without a company number', async ({ page }) => {
        organization.meta.companies[0].companyNumber = null;
        organization.meta.companies[0].VATNumber = null;
        await organization.save();
        await createOutstandingBalance(60_0000);
        await gotoBilling(page);
        await page.locator('.style-price-big').first().click();
        const paymentStep = await gotoPaymentStep(page);
        await expect(paymentStep.getByText('Bancontact').first()).toBeVisible();
        await expect(paymentStep.getByText('Via overschrijving', { exact: true })).toHaveCount(0);
        await expect(paymentStep.getByTestId('request-pro-forma')).toHaveCount(0);
    });

    test('offers a pro forma invoice next to the saved cards', async ({ page }) => {
        const customerId = 'cst_' + organization.id.substring(0, 8);
        seller.meta.registrationPaymentConfiguration.enableMandates = true;
        await seller.save();
        organization.serverMeta.mollieCustomerId = customerId;
        await organization.save();
        mollieMocker.customers.push({ id: customerId } as typeof mollieMocker.customers[number]);
        const mandate = mollieMocker.addMandate({ customerId });

        await createOutstandingBalance(60_0000);
        await gotoBilling(page);
        await page.locator('.style-price-big').first().click();
        const paymentStep = await gotoPaymentStep(page);
        await expect(paymentStep.getByText('1234')).toBeVisible();
        await expect(paymentStep.getByText('Bancontact')).toHaveCount(0);
        await requestProForma(page);

        await test.step('pay the pro forma invoice with the saved card', async () => {
            await page.getByTestId('pay-pro-forma').click();
            const view = page.getByTestId('pay-pro-forma-view');
            await expect(view.getByText('1234')).toBeVisible();
            await expect(view.getByTestId('payment-method-option')).toHaveCount(0);
            await view.getByRole('button', { name: 'Betalen' }).click();
            await expect(view).toHaveCount(0);
            const [payment] = await Payment.select().where('payingOrganizationId', organization.id).orderBy('createdAt', 'DESC').fetch();
            expect(payment.mandateId).toBe(mandate.id);
        });
    });

    test('pays the part that the credits do not cover in another way', async ({ page }) => {
        await giveCredits(200);
        await createOutstandingBalance(150_0000);
        await createOutstandingBalance(100_0000);

        await gotoBilling(page);
        await page.locator('.style-price-big').first().click();
        await page.locator('label', { hasText: 'Servicekosten' }).first().click();
        const paymentStep = await gotoPaymentStep(page);
        await expect(paymentStep.getByTestId('use-credits')).toContainText('Daarmee is alles betaald');

        await test.step('go back and select everything', async () => {
            await page.getByRole('button', { name: 'Terug' }).last().click();
            await page.getByRole('button', { name: 'Terug' }).last().click();
            await page.locator('label', { hasText: 'Servicekosten' }).first().click();
            await gotoPaymentStep(page);
            await expect(paymentStep.getByTestId('use-credits')).toContainText('€ 200 van je € 200 credits');
            await expect(paymentStep.getByTestId('credits-breakdown')).toContainText('€ 50');
        });

        await test.step('without using the credits', async () => {
            await paymentStep.getByTestId('use-credits').getByText('Betalen met credits').click();
            await expect(paymentStep.getByTestId('credits-breakdown')).toHaveCount(0);
            await paymentStep.getByTestId('use-credits').getByText('Betalen met credits').click();
        });

        await test.step('pay the remaining part via transfer', async () => {
            await selectTransfer(page);
            await paymentStep.getByTestId('save-button').click();
            const transferView = page.getByTestId('transfer-payment-view');
            await expect(transferView).toBeVisible();
            await expect(transferView).toContainText('€ 50');
            // The page below shows the used credits right away
            await expect(page.getByTestId('billing-credits')).toHaveCount(0);
        });
    });

    test('buys credits first to activate a package with a purchase order', async ({ page }) => {
        await page.goto(`${WorkerData.urls.dashboard}/beheerders/${organization.uri}/instellingen/functionaliteiten`);
        const packageRow = page.getByTestId('package-Webshops');
        const activate = packageRow.getByText('Activeren');

        await test.step('go to the credits from the checkout of the package', async () => {
            await packageRow.click();
            await activate.click();
            const paymentStep = await gotoPaymentStep(page);
            await expect(paymentStep.getByTestId('purchase-order-needs-credits')).toHaveCount(0);
            await paymentStep.getByTestId('request-pro-forma').click();
            await expect(paymentStep.getByTestId('purchase-order-needs-credits')).toContainText('minstens € 100');
            await expect(paymentStep.getByTestId('save-button')).toBeDisabled();
            await paymentStep.getByTestId('buy-credits-first').click();
            await expect(page.getByTestId('credits-price').locator('input')).toHaveValue('100');
            await expect(page.getByTestId('credit-purpose-Tickets').getByRole('checkbox')).toBeChecked();
            await expect(page.getByTestId('credit-purpose-Webshops').getByRole('checkbox')).toBeChecked();
            await expect(page.getByTestId('credit-purpose-Members').getByRole('checkbox')).not.toBeChecked();
            await expect(paymentStep).toHaveCount(0);
            await gotoPaymentStep(page);
            await expect(paymentStep).toContainText('Vooraf betaald tegoed voor ticketverkoop en webshops');
            await requestProForma(page);
        });

        await test.step('the credits page mentions the purchase', async () => {
            await gotoBilling(page);
            await page.getByTestId('credits-row').click();
            await expect(page.getByTestId('pending-credits')).toContainText('€ 100 credits');
        });

        await test.step('the invoice is the next step after the purchase order number', async () => {
            await gotoBilling(page);
            await page.getByTestId('pro-forma-row').click();
            await enterPurchaseOrderNumber(page, 'BB-2026-18');
            await page.getByTestId('create-invoice').click();
            await expect(page.getByTestId('unpaid-invoice-view')).toContainText('BB-2026-18');
            await receiveTransfer(await getLastInvoice());
        });

        await test.step('activate the package with the credits', async () => {
            await page.goto(`${WorkerData.urls.dashboard}/beheerders/${organization.uri}/instellingen/functionaliteiten`);
            await activate.click();
            const paymentStep = await gotoPaymentStep(page);
            await expect(paymentStep.getByTestId('use-credits')).toContainText('Nu gaat daar nog niets van af');
            await expect(paymentStep).toContainText('Deze kosten gaan later automatisch van je credits af');
            await paymentStep.getByTestId('save-button').click();
            await expect(activate).toHaveCount(0);
        });
    });

    test('needs at least 50 euro of credits to activate a package without another payment method', async ({ page }) => {
        seller.meta.registrationPaymentConfiguration.enableMandates = true;
        await seller.save();
        await giveCredits(40);
        await page.goto(`${WorkerData.urls.dashboard}/beheerders/${organization.uri}/instellingen/functionaliteiten`);
        const packageRow = page.getByTestId('package-Webshops');
        const activate = packageRow.getByText('Activeren');
        await packageRow.click();
        await activate.click();
        const paymentStep = await gotoPaymentStep(page);
        await expect(paymentStep.getByTestId('needs-more-credits')).toContainText('Je hebt nog € 40 credits. Vanaf € 50 credits');
        await expect(paymentStep.getByTestId('use-credits')).toHaveCount(0);
        await expect(paymentStep.getByText('Bancontact').first()).toBeVisible();

        await giveCredits(10);
        await page.reload();
        await activate.click();
        await gotoPaymentStep(page);
        await expect(paymentStep.getByTestId('use-credits')).toContainText('Je hebt € 50 credits');
        await expect(paymentStep.getByTestId('needs-more-credits')).toHaveCount(0);
        await paymentStep.getByTestId('save-button').click();
        await expect(activate).toHaveCount(0);
    });

    test('buys enough credits for the outstanding amount and the package', async ({ page }) => {
        await createOutstandingBalance(180_0000);
        await page.goto(`${WorkerData.urls.dashboard}/beheerders/${organization.uri}/instellingen/functionaliteiten`);
        const packageRow = page.getByTestId('package-Webshops');
        await packageRow.click();
        await packageRow.getByText('Activeren').click();
        const paymentStep = await gotoPaymentStep(page);
        await paymentStep.getByTestId('request-pro-forma').click();
        await expect(paymentStep.getByTestId('purchase-order-needs-credits')).toContainText('€ 230');
        await paymentStep.getByTestId('buy-credits-first').click();
        await expect(page.getByTestId('credits-price').locator('input')).toHaveValue('230');
    });

    test('never pays while the price is loading after turning the credits off', async ({ page }) => {
        await giveCredits(200);
        await createOutstandingBalance(150_0000);
        await gotoBilling(page);
        await page.locator('.style-price-big').first().click();
        const paymentStep = await gotoPaymentStep(page);
        await expect(paymentStep.getByTestId('use-credits')).toContainText('Daarmee is alles betaald');
        await expect(paymentStep.getByText('Bancontact')).toHaveCount(0);

        let release = () => {};
        const released = new Promise<void>(resolve => release = resolve);
        await page.route('**/checkout', async (route) => {
            await released;
            await route.continue();
        });
        await paymentStep.getByTestId('use-credits').getByText('Betalen met credits').click();
        await paymentStep.getByTestId('save-button').click({ force: true });
        release();

        await expect(paymentStep.getByText('Bancontact').first()).toBeVisible();
        const getCreditPayments = async () => await Payment.select()
            .where('payingOrganizationId', organization.id)
            .where('method', PaymentMethod.Credits)
            .fetch();
        expect(await getCreditPayments()).toHaveLength(0);

        await test.step('pay with the credits after all', async () => {
            const loaded = page.waitForResponse('**/checkout');
            await paymentStep.getByTestId('use-credits').getByText('Betalen met credits').click();
            await loaded;
            await expect(paymentStep.getByText('Bancontact')).toHaveCount(0);
            await expect(paymentStep.locator('.loading-button.loading')).toHaveCount(0);
            await paymentStep.getByTestId('save-button').click();
            await expect(paymentStep).toHaveCount(0);
            expect(await getCreditPayments()).toHaveLength(1);
            await page.getByRole('button', { name: 'Sluiten' }).last().click();
            await expect(page.getByTestId('billing-credits')).toContainText('€ 50');
        });
    });

    test('keeps the credits usable after the seller turns credits off', async ({ page }) => {
        seller.meta.registrationPaymentConfiguration.enableCredits = false;
        await seller.save();
        const url = `${WorkerData.urls.dashboard}/beheerders/${organization.uri}/instellingen/betalingen`;

        await test.step('without credits, nothing is offered', async () => {
            await createOutstandingBalance(60_0000);
            await page.goto(url);
            await page.locator('.style-price-big').first().click();
            const paymentStep = await gotoPaymentStep(page);
            await expect(paymentStep.getByText('Via overschrijving', { exact: true })).toBeVisible();
            await expect(paymentStep.getByTestId('request-pro-forma')).toHaveCount(0);
            await page.goto(url);
            await expect(page.locator('.style-price-big').first()).toContainText('€ 60');
            await expect(page.getByTestId('credits-row')).toHaveCount(0);
        });

        await test.step('existing credits can be used, but new ones cannot be bought', async () => {
            await giveCredits(200);
            await createOutstandingBalance(50_0000);
            await gotoBilling(page);
            await page.getByTestId('credits-row').click();
            await expect(page.getByTestId('credits-balance')).toContainText('€ 140');
            await expect(page.getByTestId('buy-credits')).toHaveCount(0);

            await gotoBilling(page);
            await page.locator('.style-price-big').first().click();
            const paymentStep = await gotoPaymentStep(page);
            await expect(paymentStep.getByTestId('use-credits')).toContainText('Daarmee is alles betaald');
            await paymentStep.getByTestId('save-button').click();
            await expect(page.getByTestId('payment-success-view')).toBeVisible();
        });
    });

    test('credits have a minimum purchase', async ({ page }) => {
        await gotoBilling(page);
        await page.getByTestId('credits-row').click();
        await page.getByTestId('buy-credits').click();
        const input = page.getByTestId('credits-price').locator('input');
        await input.fill('50');
        await input.blur();
        await expect(input).toHaveValue('100');
    });
});
