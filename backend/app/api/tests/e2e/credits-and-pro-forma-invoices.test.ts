import { SimpleError } from '@stamhoofd/common-errors';
import type { Endpoint } from '@stamhoofd/node-endpoints';
import { Request } from '@stamhoofd/node-endpoints';
import type { Token } from '@stamhoofd/models';
import {
    BalanceItem,
    BalanceItemFactory,
    BalanceItemPayment,
    EmailTemplateFactory,
    GroupFactory,
    Invoice,
    MemberFactory,
    Organization,
    OrganizationFactory,
    Payment,
    RegistrationFactory,
} from '@stamhoofd/models';
import { CreditAccount } from '@stamhoofd/models/models/CreditAccount.js';
import { CreditMutation } from '@stamhoofd/models/models/CreditMutation.js';
import { ProFormaInvoice } from '@stamhoofd/models/models/ProFormaInvoice.js';
import { Email, EmailMocker } from '@stamhoofd/email';
import { SQL } from '@stamhoofd/node-sql';
import { QueueHandler } from '@stamhoofd/queues';
import {
    File,
    Address,
    BalanceItemStatus,
    BalanceItemType,
    Company,
    InvoicedBalanceItem as InvoicedBalanceItemStruct,
    InvoiceStruct,
    EmailTemplateType,
    MollieOnboarding,
    MollieStatus,
    OrganizationCheckout,
    OrganizationType,
    PackagePurchases,
    PaymentCustomer,
    PaymentMethod,
    PaymentMethodSettings,
    PaymentStatus,
    Permissions,
    STPackageBundle,
    PaymentType,
    TransferSettings,
    VATExcemptReason,
} from '@stamhoofd/structures';
import {
    CREDITS_FEATURE_FLAG,
    CreditPurpose,
} from '@stamhoofd/structures/billing/CreditBalance.js';
import {
    ConvertProFormaInvoiceRequest,
    PatchProFormaInvoiceRequest,
    PayProFormaInvoiceRequest,
} from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import { CreateMandateSettings } from '@stamhoofd/structures/checkout/CreateMandateSettings.js';
import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { Country } from '@stamhoofd/types/Country';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { MollieMocker } from '../helpers/MollieMocker.js';
import { ViesMocker } from '../helpers/ViesMocker.js';
import { testServer } from '../helpers/TestServer.js';
import { initAdmin } from '../init/index.js';
import { initMembershipOrganization } from '../init/initMembershipOrganization.js';
import { useCredits } from '../../src/crons/credits.js';
import { createInvoicesFor } from '../../src/crons/invoices.js';
import { BalanceItemService } from '../../src/services/BalanceItemService.js';
import { PaymentReallocationService } from '../../src/services/PaymentReallocationService.js';
import { CreditPaymentService } from '../../src/services/CreditPaymentService.js';
import { CreditService } from '../../src/services/CreditService.js';
import { AuthenticatedStructures } from '../../src/helpers/AuthenticatedStructures.js';
import { sendCreditsCopy } from '../../src/helpers/sendCreditsCopy.js';
import { InvoiceService } from '../../src/services/InvoiceService.js';
import { InvoicePdfService } from '../../src/services/InvoicePdfService.js';
import { InvoiceXMlService } from '../../src/services/InvoiceXMLService.js';
import { PaymentService } from '../../src/services/PaymentService.js';
import { ConvertProFormaInvoiceEndpoint } from '../../src/endpoints/organization/dashboard/billing/ConvertProFormaInvoiceEndpoint.js';
import { CreateProFormaInvoiceEndpoint } from '../../src/endpoints/organization/dashboard/billing/CreateProFormaInvoiceEndpoint.js';
import { DeleteProFormaInvoiceEndpoint } from '../../src/endpoints/organization/dashboard/billing/DeleteProFormaInvoiceEndpoint.js';
import { GetCreditsEndpoint } from '../../src/endpoints/organization/dashboard/billing/GetCreditsEndpoint.js';
import { GetProFormaInvoicesEndpoint } from '../../src/endpoints/organization/dashboard/billing/GetProFormaInvoicesEndpoint.js';
import { GetOrganizationMandatesEndpoint } from '../../src/endpoints/organization/dashboard/billing/GetOrganizationMandatesEndpoint.js';
import { OrganizationCheckoutEndpoint } from '../../src/endpoints/organization/dashboard/billing/OrganizationCheckoutEndpoint.js';
import { PatchProFormaInvoiceEndpoint } from '../../src/endpoints/organization/dashboard/billing/PatchProFormaInvoiceEndpoint.js';
import { PayProFormaInvoiceEndpoint } from '../../src/endpoints/organization/dashboard/billing/PayProFormaInvoiceEndpoint.js';

const EURO = 1_0000;

describe('E2E.CreditsAndProFormaInvoices', () => {
    let seller: Organization;
    const mollieMocker = new MollieMocker();
    const viesMocker = new ViesMocker();

    beforeAll(async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        mollieMocker.start();
        viesMocker.validNumbers.add('0123456749');
        viesMocker.validNumbers.add('004495445B01');
        viesMocker.start();
        seller = await initMembershipOrganization();
        seller.meta.invoicesEnabled = true;
        seller.meta.companies = [
            Company.create({
                name: 'Stamhoofd',
                companyNumber: '0700000000',
                VATNumber: 'BE0700000000',
                address: Address.create({
                    street: 'Demostraat',
                    number: '12',
                    city: 'Gent',
                    postalCode: '9000',
                    country: Country.Belgium,
                }),
            }),
        ];
        const configuration = seller.meta.registrationPaymentConfiguration;
        configuration.paymentMethods = [PaymentMethod.Transfer, PaymentMethod.Bancontact];
        configuration.transferSettings = TransferSettings.create({ iban: 'BE56587127952688' });
        configuration.enableCredits = true;
        seller.privateMeta.mollieOnboarding = MollieOnboarding.create({
            canReceivePayments: true,
            canReceiveSettlements: true,
            status: MollieStatus.Completed,
        });
        await seller.save();
        await mollieMocker.setupToken(seller);
    });

    afterAll(() => {
        viesMocker.stop();
        mollieMocker.stop();
    });

    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    const createBuyer = async ({
        enabled = true,
        companyNumber = '0123456749' as string | null,
    } = {}) => {
        const organization = await new OrganizationFactory({}).create();
        organization.meta.companies = [
            Company.create({
                name: organization.name,
                companyNumber,
                address: organization.address,
            }),
        ];
        if (enabled) {
            organization.privateMeta.featureFlags = [CREDITS_FEATURE_FLAG];
        }
        await organization.save();
        const { adminToken } = await initAdmin({ organization });
        return { organization, token: adminToken };
    };

    const request = async (
        endpoint: Endpoint<any, any, any, any>,
        method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
        path: string,
        { organization, token }: { organization: Organization; token: Token },
        body?: any,
    ) => {
        const r = Request.buildJson(
            method,
            `/billing/${seller.id}/${path}`,
            organization.getApiHost(),
            body,
        );
        r.headers.authorization = 'Bearer ' + token.accessToken;
        return (await testServer.test(endpoint, r)).body;
    };

    const buildCheckout = (
        organization: Organization,
        options: {
            credits?: number;
            creditPurposes?: CreditPurpose[];
            balances?: BalanceItem[];
            bundles?: STPackageBundle[];
            paymentMethod?: PaymentMethod;
            proForma?: boolean;
            creditsPrice?: number;
        },
    ) =>
        OrganizationCheckout.create({
            purchases: PackagePurchases.create({
                credits: options.credits ?? 0,
                creditPurposes: options.creditPurposes ?? [],
                packageBundles: options.bundles ?? [],
            }),
            balances: new Map((options.balances ?? []).map((b) => [b.id, b.priceOpen])),
            customer: PaymentCustomer.create({
                firstName: 'Test',
                lastName: 'Buyer',
                email: 'buyer@example.com',
                company: organization.defaultCompanies[0],
            }),
            paymentMethod: options.paymentMethod ?? null,
            proForma: options.proForma ?? false,
            creditsPrice: options.creditsPrice ?? 0,
            redirectUrl: new URL('https://example.com/redirect'),
            cancelUrl: new URL('https://example.com/cancel'),
        });

    const createBalance = async (organization: Organization, euro: number) => {
        const item = await new BalanceItemFactory({
            organizationId: seller.id,
            payingOrganizationId: organization.id,
            type: BalanceItemType.ServiceFee,
            amount: 1,
            unitPrice: euro * EURO,
            status: BalanceItemStatus.Due,
        }).create();
        item.VATPercentage = 21;
        item.VATIncluded = true;
        await item.save();
        await BalanceItemService.updatePaidAndPending([item]);
        return await BalanceItem.getByID(item.id, true);
    };

    const setStatus = async (paymentId: string, status: PaymentStatus) => {
        await PaymentService.handlePaymentStatusUpdate({
            payment: await Payment.getByID(paymentId, true),
            organization: seller,
            status,
        });
    };

    const payOutstanding = async ({ organization }: { organization: Organization }) =>
        await CreditPaymentService.payOutstanding({
            sellingOrganization: seller,
            payingOrganization: organization,
        });

    /** Creates all invoices, including the monthly ones */
    const invoiceLater = async () =>
        await createInvoicesFor(await Organization.getByID(seller.id, true), {
            now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
        });

    const getCredits = async (buyer: { organization: Organization; token: Token }) =>
        (await request(new GetCreditsEndpoint(), 'GET', 'credits', buyer)).balance;

    const createProForma = async (
        buyer: { organization: Organization; token: Token },
        checkout: OrganizationCheckout,
    ) =>
        await request(
            new CreateProFormaInvoiceEndpoint(),
            'POST',
            'pro-forma-invoices',
            buyer,
            checkout,
        );

    const convert = async (
        buyer: { organization: Organization; token: Token },
        id: string,
        purchaseOrderNumber: string | null,
    ) =>
        await request(
            new ConvertProFormaInvoiceEndpoint(),
            'POST',
            `pro-forma-invoices/${id}/invoice`,
            buyer,
            ConvertProFormaInvoiceRequest.create({ purchaseOrderNumber }),
        );

    const pay = async (
        buyer: { organization: Organization; token: Token },
        id: string,
        paymentMethod: PaymentMethod,
        purchaseOrderNumber: string | null = null,
    ) =>
        await request(
            new PayProFormaInvoiceEndpoint(),
            'POST',
            `pro-forma-invoices/${id}/payment`,
            buyer,
            PayProFormaInvoiceRequest.create({
                purchaseOrderNumber,
                paymentMethod,
                redirectUrl: new URL('https://example.com/redirect'),
                cancelUrl: new URL('https://example.com/cancel'),
            }),
        );

    const list = async (buyer: { organization: Organization; token: Token }) =>
        (await request(new GetProFormaInvoicesEndpoint(), 'GET', 'pro-forma-invoices', buyer)).map(
            (p: { id: string }) => p.id,
        );

    const getInvoices = async ({ organization }: { organization: Organization }) =>
        await Invoice.select().where('payingOrganizationId', organization.id).fetch();

    const cancel = async (buyer: { organization: Organization; token: Token }, id: string) =>
        await request(
            new DeleteProFormaInvoiceEndpoint(),
            'DELETE',
            'pro-forma-invoices/' + id,
            buyer,
        );

    const payViaTransfer = async (
        buyer: { organization: Organization; token: Token },
        options: { credits?: number; balances?: BalanceItem[] },
    ) =>
        await request(
            new OrganizationCheckoutEndpoint(),
            'POST',
            'checkout',
            buyer,
            buildCheckout(buyer.organization, {
                ...options,
                paymentMethod: PaymentMethod.Transfer,
            }),
        );

    const withMandates = async (handler: () => Promise<void>) => {
        const configuration = seller.meta.registrationPaymentConfiguration;
        configuration.enableMandates = true;
        await seller.save();
        try {
            await handler();
        } finally {
            configuration.enableMandates = false;
            await seller.save();
        }
    };

    const withoutCredits = async (handler: () => Promise<void>) => {
        const configuration = seller.meta.registrationPaymentConfiguration;
        configuration.enableCredits = false;
        await seller.save();
        try {
            await handler();
        } finally {
            configuration.enableCredits = true;
            await seller.save();
        }
    };

    /** Buys credits with a pro forma invoice and pays the invoice */
    const buyCredits = async (
        buyer: { organization: Organization; token: Token },
        credits = 200 * EURO,
    ) => {
        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { credits }),
        );
        const { payment } = await convert(buyer, proForma.id, 'BB-1');
        await setStatus(payment.id, PaymentStatus.Succeeded);
        // New credits also pay the outstanding amounts
        await QueueHandler.awaitAll();
        return payment;
    };

    test('Credits are available after the invoice with the purchase order number is paid', async () => {
        const buyer = await createBuyer();

        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { credits: 200 * EURO }),
        );
        expect(proForma.number).toMatch(/^PRO-\d+$/);
        expect(proForma.invoice.number).toBeNull();
        expect(proForma.invoice.totalWithVAT).toBe(200 * EURO);
        expect(proForma.invoice.VATTotalAmount).toBe(34_7100);
        expect(proForma.pdf).not.toBeNull();

        const html = await InvoicePdfService.generateProFormaHtml(
            await ProFormaInvoice.getByID(proForma.id, true),
        );
        expect(html).toContain(proForma.number);
        expect(html).toContain('Dit is geen factuur');
        expect(html).toContain(`${Formatter.price(200 * EURO)} credits`);
        expect(html).toContain('Credits betalen we niet terug');

        // Requesting it doesn't start a payment
        expect(proForma.invoice.payments).toHaveLength(0);
        expect(html).not.toContain('BE56587127952688');

        const { payment, invoice } = await convert(buyer, proForma.id, ' BB-2026-15 ');
        expect(invoice).toMatchObject({
            number: expect.any(String),
            reference: 'BB-2026-15',
            totalWithVAT: 200 * EURO,
        });
        expect(payment).toMatchObject({
            method: PaymentMethod.Transfer,
            price: 200 * EURO,
            invoiceId: invoice.id,
        });
        expect(payment.status).not.toBe(PaymentStatus.Succeeded);
        expect(await getCredits(buyer)).toBe(0);

        const invoiceHtml = await InvoicePdfService.generateHtml(
            await Invoice.getByID(invoice.id, true),
        );
        expect(invoiceHtml).toContain('BB-2026-15');
        expect(invoiceHtml).toContain('BE56587127952688');
        expect(invoiceHtml).toContain(payment.transferDescription);

        // Still listed, to pay the invoice
        expect(await list(buyer)).toEqual([proForma.id]);

        await setStatus(payment.id, PaymentStatus.Succeeded);
        expect(await getCredits(buyer)).toBe(200 * EURO);

        // Paid: no longer listed, and not possible a second time
        expect(await list(buyer)).toHaveLength(0);
        await expect(convert(buyer, proForma.id, 'BB-2')).rejects.toThrow(
            STExpect.simpleError({ code: 'already_converted' }),
        );
    });

    describe('Copies for Stamhoofd', () => {
        const getCopies = async ({ organization }: { organization: Organization }) =>
            (await EmailMocker.transactional.getSucceededEmails()).filter(
                (e) => e.to.includes('hallo@stamhoofd.be') && e.subject.includes(organization.name),
            );

        /** Like in production: tests get a public file without a signature */
        const createSignedPdf = async () => {
            const file = new File({
                id: uuidv4(),
                server: 'https://' + STAMHOOFD.SPACES_BUCKET + '.' + STAMHOOFD.SPACES_ENDPOINT,
                path: 'invoices/test.pdf',
                size: 1,
                isPrivate: true,
                contentType: 'application/pdf',
            });
            await file.sign();
            return file;
        };

        test('Get the pro forma invoice and the invoice for credits', async ({
            onTestFinished,
        }) => {
            const originalRender = InvoicePdfService['renderPdf'];
            const originalSignedUrl = File.getWithSignedUrl;
            InvoicePdfService['renderPdf'] = createSignedPdf;
            File.getWithSignedUrl = async (file) => {
                file.signedUrl = 'https://signed.example.com/test.pdf';
                return await Promise.resolve(file);
            };
            onTestFinished(() => {
                InvoicePdfService['renderPdf'] = originalRender;
                File.getWithSignedUrl = originalSignedUrl;
            });
            const buyer = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const name = buyer.organization.name;
            expect(await getCopies(buyer)).toMatchObject([
                {
                    subject: `Pro forma ${proForma.number} voor credits: ${name}`,
                    attachments: [
                        {
                            filename: proForma.number + '.pdf',
                            href: 'https://signed.example.com/test.pdf',
                        },
                    ],
                },
            ]);

            const { invoice } = await convert(buyer, proForma.id, 'BB-1');
            const [, copy, ...others] = await getCopies(buyer);
            expect(others).toHaveLength(0);
            expect(copy).toMatchObject({
                subject: `Factuur ${invoice.number} voor credits: ${name}`,
                text: expect.stringContaining('Bestelbonnummer: BB-1'),
                attachments: [{ contentType: 'application/pdf' }],
            });
        });

        test('Get the pro forma invoice of a transfer for credits', async () => {
            const buyer = await createBuyer();
            const { proFormaInvoice } = await payViaTransfer(buyer, { credits: 200 * EURO });
            expect(await getCopies(buyer)).toMatchObject([
                { subject: expect.stringContaining(proFormaInvoice.number) },
            ]);
        });

        test('A failure does not affect the pro forma invoice and the invoice', async ({
            onTestFinished,
        }) => {
            const spy = vi.spyOn(Email, 'getWebmasterFromEmail').mockImplementation(() => {
                throw new Error('Failed');
            });
            onTestFinished(() => spy.mockRestore());
            const buyer = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const { invoice } = await convert(buyer, proForma.id, 'BB-1');
            expect(spy).toHaveBeenCalled();
            expect(await getCopies(buyer)).toHaveLength(0);
            expect(await getInvoices(buyer)).toMatchObject([{ id: invoice.id }]);
            expect(await ProFormaInvoice.getByID(proForma.id, true)).toMatchObject({
                invoiceId: invoice.id,
            });
        });

        test('Get the invoice when its PDF is only created later', async () => {
            const buyer = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const { invoice } = await convert(buyer, proForma.id, 'BB-1');
            const model = await Invoice.getByID(invoice.id, true);
            const count = (await getCopies(buyer)).length;

            await InvoiceService.retryInvoiceGenerationAndSending(model);
            expect(await getCopies(buyer)).toHaveLength(count);

            model.pdf = null;
            await InvoiceService.retryInvoiceGenerationAndSending(model);
            expect(await getCopies(buyer)).toHaveLength(count + 1);
        });

        test('Never get invoices of other organizations', async () => {
            const buyer = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const count = (await getCopies(buyer)).length;
            const { customer, items, totalWithVAT } = proForma.invoice;
            const send = async (organizationId: string) =>
                await sendCreditsCopy({
                    organizationId,
                    title: 'Factuur',
                    number: '1',
                    customer,
                    items,
                    price: totalWithVAT,
                    reference: null,
                    pdf: null,
                    filename: 'test.pdf',
                });
            await send(buyer.organization.id);
            expect(await getCopies(buyer)).toHaveLength(count);
            await send(seller.id);
            expect(await getCopies(buyer)).toHaveLength(count + 1);
        });

        test('Do not get other pro forma invoices and invoices', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { balances: [item] }),
            );
            await convert(buyer, proForma.id, 'BB-1');
            expect(await getInvoices(buyer)).toHaveLength(1);
            expect(await getCopies(buyer)).toHaveLength(0);
        });
    });

    test('Credits and pro forma invoices are not available on other platforms, also with the feature flag', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const buyer = await createBuyer();
        const item = await createBalance(buyer.organization, 30);
        const error = STExpect.simpleError({ code: 'unavailable' });
        for (const options of [{ credits: 200 * EURO }, { balances: [item] }]) {
            await expect(
                createProForma(buyer, buildCheckout(buyer.organization, options)),
            ).rejects.toThrow(error);
        }
        await expect(payViaTransfer(buyer, { credits: 200 * EURO })).rejects.toThrow(error);
        await expect(getCredits(buyer)).rejects.toThrow(error);
        await expect(list(buyer)).rejects.toThrow(error);

        const { payment, proFormaInvoice } = await payViaTransfer(buyer, { balances: [item] });
        expect(payment.method).toBe(PaymentMethod.Transfer);
        expect(proFormaInvoice).toBeNull();
    });

    describe('When the seller turns credits off', () => {
        test('New credits and pro forma invoices are not possible', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            await withoutCredits(async () => {
                const error = STExpect.simpleError({ code: 'unavailable' });
                for (const options of [{ credits: 200 * EURO }, { balances: [item] }]) {
                    await expect(
                        createProForma(buyer, buildCheckout(buyer.organization, options)),
                    ).rejects.toThrow(error);
                }
                await expect(payViaTransfer(buyer, { credits: 200 * EURO })).rejects.toThrow(error);

                const { payment, proFormaInvoice } = await payViaTransfer(buyer, {
                    balances: [item],
                });
                expect(payment.method).toBe(PaymentMethod.Transfer);
                expect(proFormaInvoice).toBeNull();
            });
        });

        const removeFeatureFlag = async ({ organization }: { organization: Organization }) => {
            organization.privateMeta.featureFlags = [];
            await organization.save();
        };

        test('Credits that were bought earlier can still be used, also without the feature flag', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            await removeFeatureFlag(buyer);
            await withoutCredits(async () => {
                expect(await getCredits(buyer)).toBe(200 * EURO);

                const item = await createBalance(buyer.organization, 30);
                const checkout = (proForma: boolean) =>
                    request(
                        new OrganizationCheckoutEndpoint(),
                        'POST',
                        'checkout',
                        buyer,
                        buildCheckout(buyer.organization, {
                            balances: [item],
                            paymentMethod: PaymentMethod.Credits,
                            proForma,
                        }),
                    );
                expect(await checkout(true)).toMatchObject({
                    creditsBalance: 200 * EURO,
                    canPayAllWithCredits: true,
                });
                expect((await checkout(false)).payment.method).toBe(PaymentMethod.Credits);
                expect(await getCredits(buyer)).toBe(170 * EURO);

                // New charges are paid automatically
                await createBalance(buyer.organization, 60);
                await payOutstanding(buyer);
                expect(await getCredits(buyer)).toBe(110 * EURO);
            });
        });

        test('Pro forma invoices that were requested earlier can still be converted and paid, also without the feature flag', async () => {
            const buyer = await createBuyer();
            const requested = async () =>
                await createProForma(
                    buyer,
                    buildCheckout(buyer.organization, { credits: 200 * EURO }),
                );
            const first = await requested();
            const second = await requested();
            await removeFeatureFlag(buyer);
            await withoutCredits(async () => {
                expect((await list(buyer)).sort()).toEqual([first.id, second.id].sort());

                const saved = await request(
                    new PatchProFormaInvoiceEndpoint(),
                    'PATCH',
                    `pro-forma-invoices/${first.id}`,
                    buyer,
                    PatchProFormaInvoiceRequest.create({ purchaseOrderNumber: 'BB-1' }),
                );
                expect(saved.purchaseOrderNumber).toBe('BB-1');
                const { payment } = await convert(buyer, first.id, 'BB-1');
                await setStatus(payment.id, PaymentStatus.Succeeded);
                const transfer = (await pay(buyer, second.id, PaymentMethod.Transfer)).payment;
                await setStatus(transfer.id, PaymentStatus.Succeeded);

                expect(await getCredits(buyer)).toBe(400 * EURO);
            });
        });
    });

    test('Outstanding amounts can be paid with a purchase order', async () => {
        const buyer = await createBuyer();
        const first = await createBalance(buyer.organization, 30);
        const second = await createBalance(buyer.organization, 12);

        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { balances: [first, second] }),
        );
        expect(proForma.invoice.totalWithVAT).toBe(42 * EURO);
        // A payment would postpone charging these amounts
        expect(proForma.invoice.payments).toHaveLength(0);

        for (const number of [null, ' ']) {
            await expect(convert(buyer, proForma.id, number)).rejects.toThrow(
                STExpect.simpleError({ code: 'missing_purchase_order_number' }),
            );
        }
        expect(await getInvoices(buyer)).toHaveLength(0);

        const { payment, invoice } = await convert(buyer, proForma.id, 'BB-1');
        expect(payment).toMatchObject({ method: PaymentMethod.Transfer, price: 42 * EURO });
        expect(invoice.reference).toBe('BB-1');

        await setStatus(payment.id, PaymentStatus.Succeeded);
        for (const item of [first, second]) {
            const updated = await BalanceItem.getByID(item.id, true);
            expect(updated.priceOpen).toBe(0);
            expect(updated.priceInvoiced).toBe(updated.pricePaid);
        }
        expect(await getCredits(buyer)).toBe(0);
    });

    test('Outstanding amounts can be paid via transfer immediately', async () => {
        const buyer = await createBuyer({ enabled: false });
        const item = await createBalance(buyer.organization, 30);

        const { payment, proFormaInvoice } = await payViaTransfer(buyer, { balances: [item] });
        expect(payment).toMatchObject({
            method: PaymentMethod.Transfer,
            price: 30 * EURO,
            transferDescription: expect.any(String),
        });
        // Not without the feature flag
        expect(proFormaInvoice).toBeNull();
    });

    describe('Pro forma invoice of a transfer', () => {
        test('Is created automatically, and the invoice after receiving the money', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, { balances: [item] });

            expect(proFormaInvoice.number).toMatch(/^PRO-\d+$/);
            expect(proFormaInvoice.pdf).not.toBeNull();
            expect(proFormaInvoice.invoice.totalWithVAT).toBe(30 * EURO);
            expect(proFormaInvoice.invoice.payments[0].id).toBe(payment.id);
            const html = await InvoicePdfService.generateProFormaHtml(
                await ProFormaInvoice.getByID(proFormaInvoice.id, true),
            );
            expect(html).toContain('BE56587127952688');
            expect(html).toContain(payment.transferDescription);
            expect(await list(buyer)).toEqual([proFormaInvoice.id]);

            expect(await getInvoices(buyer)).toHaveLength(0);
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await list(buyer)).toEqual([]);
            await createInvoicesFor(await Organization.getByID(seller.id, true), {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            const invoices = await getInvoices(buyer);
            expect(invoices).toHaveLength(1);
            expect(invoices[0].totalWithVAT).toBe(30 * EURO);

            await expect(convert(buyer, proFormaInvoice.id, 'BB-1')).rejects.toThrow(
                STExpect.simpleError({ code: 'already_converted' }),
            );
        });

        test('Can still be converted to an invoice with a purchase order number', async () => {
            const buyer = await createBuyer();
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, {
                credits: 200 * EURO,
            });
            const { invoice, payment: invoiced } = await convert(buyer, proFormaInvoice.id, 'BB-1');
            expect(invoice.reference).toBe('BB-1');
            expect(invoiced.id).toBe(payment.id);
        });

        test('Canceling it cancels the transfer', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, { balances: [item] });
            expect((await BalanceItem.getByID(item.id, true)).priceOpen).toBe(0);

            await cancel(buyer, proFormaInvoice.id);
            expect((await Payment.getByID(payment.id, true)).status).toBe(PaymentStatus.Failed);
            expect((await BalanceItem.getByID(item.id, true)).priceOpen).toBe(30 * EURO);
        });

        test('Cannot be canceled after receiving the money', async () => {
            const buyer = await createBuyer();
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, {
                credits: 200 * EURO,
            });
            await setStatus(payment.id, PaymentStatus.Succeeded);
            await expect(cancel(buyer, proFormaInvoice.id)).rejects.toThrow(
                STExpect.simpleError({ code: 'already_converted' }),
            );
            expect(await getCredits(buyer)).toBe(200 * EURO);
        });

        test('The transfer still works when the PDF cannot be created', async () => {
            const buyer = await createBuyer();
            const spy = vi
                .spyOn(InvoicePdfService, 'generateProFormaPdf')
                .mockRejectedValueOnce(new Error('Renderer unavailable'));
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, {
                credits: 200 * EURO,
            });
            spy.mockRestore();
            expect(payment.price).toBe(200 * EURO);
            expect(proFormaInvoice).toBeNull();
            expect(await list(buyer)).toEqual([]);
        });

        test('Credits that are not paid are never owed', async () => {
            const buyer = await createBuyer();
            const { payment } = await payViaTransfer(buyer, { credits: 200 * EURO });
            const getPurchase = async () =>
                (
                    await BalanceItem.select()
                        .where('payingOrganizationId', buyer.organization.id)
                        .fetch()
                )[0];

            await setStatus(payment.id, PaymentStatus.Failed);
            expect(await getPurchase()).toMatchObject({
                status: BalanceItemStatus.Hidden,
                priceOpen: 0,
            });

            // Received after all
            await setStatus(payment.id, PaymentStatus.Pending);
            expect(await getPurchase()).toMatchObject({
                status: BalanceItemStatus.Due,
                priceOpen: 0,
            });
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getCredits(buyer)).toBe(200 * EURO);
        });
    });

    describe('Paying a pro forma invoice', () => {
        const requestCredits = async () => {
            const buyer = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            return { buyer, proForma };
        };

        test('Creates the invoice after an online payment, also after a failed attempt', async () => {
            const { buyer, proForma } = await requestCredits();

            const first = await pay(buyer, proForma.id, PaymentMethod.Bancontact, 'BB-1');
            expect(first.paymentUrl).toEqual(expect.any(String));
            await mollieMocker.failPayment();
            expect(await getInvoices(buyer)).toHaveLength(0);
            expect(await list(buyer)).toEqual([proForma.id]);

            const second = await pay(buyer, proForma.id, PaymentMethod.Bancontact, 'BB-2');
            expect(second.payment.id).not.toBe(first.payment.id);
            expect(await getInvoices(buyer)).toHaveLength(0);
            await mollieMocker.succeedPayment();

            const invoices = await getInvoices(buyer);
            expect(invoices).toHaveLength(1);
            expect(invoices[0]).toMatchObject({ reference: 'BB-2', totalWithVAT: 200 * EURO });
            expect((await Payment.getByID(second.payment.id, true)).invoiceId).toBe(invoices[0].id);
            expect(await getCredits(buyer)).toBe(200 * EURO);
            expect(await list(buyer)).toEqual([]);
        });

        test('Starting a new online payment cancels the previous one', async () => {
            const { buyer, proForma } = await requestCredits();
            const first = await pay(buyer, proForma.id, PaymentMethod.Bancontact);
            const second = await pay(buyer, proForma.id, PaymentMethod.Bancontact);
            expect((await Payment.getByID(first.payment.id, true)).status).toBe(
                PaymentStatus.Failed,
            );
            expect((await Payment.getByID(second.payment.id, true)).status).not.toBe(
                PaymentStatus.Failed,
            );
        });

        test('Adds the transfer to the PDF, and creates the invoice after receiving the money', async () => {
            const { buyer, proForma } = await requestCredits();
            const { payment, proFormaInvoice } = await pay(
                buyer,
                proForma.id,
                PaymentMethod.Transfer,
                'BB-1',
            );
            expect(proFormaInvoice.invoice.payments[0].id).toBe(payment.id);
            expect(
                await InvoicePdfService.generateProFormaHtml(
                    await ProFormaInvoice.getByID(proForma.id, true),
                ),
            ).toContain(payment.transferDescription);

            // The same transfer when choosing it again
            expect((await pay(buyer, proForma.id, PaymentMethod.Transfer, 'BB-1')).payment.id).toBe(
                payment.id,
            );

            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getInvoices(buyer)).toMatchObject([{ reference: 'BB-1' }]);
        });

        test('A purchase order number that is saved later is on the invoice', async () => {
            const buyer = await createBuyer();
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, {
                credits: 200 * EURO,
            });
            const save = async (by: typeof buyer, purchaseOrderNumber: string) =>
                await request(
                    new PatchProFormaInvoiceEndpoint(),
                    'PATCH',
                    'pro-forma-invoices/' + proFormaInvoice.id,
                    by,
                    PatchProFormaInvoiceRequest.create({ purchaseOrderNumber }),
                );
            expect(await save(buyer, ' BB-7 ')).toMatchObject({ purchaseOrderNumber: 'BB-7' });
            await expect(save(await createBuyer(), 'BB-8')).rejects.toThrow(
                STExpect.simpleError({ code: 'not_found' }),
            );

            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getInvoices(buyer)).toMatchObject([{ reference: 'BB-7' }]);
            await expect(save(buyer, 'BB-9')).rejects.toThrow(
                STExpect.simpleError({ code: 'already_converted' }),
            );
        });

        test('Tries again when creating the invoice fails after the payment', async () => {
            const { buyer, proForma } = await requestCredits();
            const { payment } = await pay(buyer, proForma.id, PaymentMethod.Transfer, 'BB-1');
            const spy = vi
                .spyOn(InvoicePdfService, 'generatePdf')
                .mockRejectedValueOnce(new Error('Renderer unavailable'));
            await setStatus(payment.id, PaymentStatus.Succeeded);
            spy.mockRestore();
            expect(await getCredits(buyer)).toBe(200 * EURO);
            expect(await getInvoices(buyer)).toHaveLength(0);

            await createInvoicesFor(await Organization.getByID(seller.id, true));
            expect(await getInvoices(buyer)).toMatchObject([{ reference: 'BB-1' }]);
        });

        /** Paid € 100 online, lowered to € 80 afterwards and not invoiced yet */
        const createUninvoicedDiscount = async (buyer: Awaited<ReturnType<typeof createBuyer>>) => {
            const paid = await createBalance(buyer.organization, 100);
            const { payment } = await payViaTransfer(buyer, { balances: [paid] });
            await ProFormaInvoice.delete().where('transferPaymentId', payment.id);
            await setStatus(payment.id, PaymentStatus.Succeeded);
            const lowered = await BalanceItem.getByID(paid.id, true);
            lowered.unitPrice = 80 * EURO;
            await lowered.save();
            await BalanceItemService.updatePaidAndPending([lowered]);
        };

        test('A discount from a payment without an invoice is not on a requested pro forma invoice', async () => {
            const buyer = await createBuyer();
            await createUninvoicedDiscount(buyer);
            const item = await createBalance(buyer.organization, 200);
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { balances: [item] }),
            );
            expect(proForma.invoice.totalWithVAT).toBe(200 * EURO);
            const { invoice } = await convert(buyer, proForma.id, 'BB-1');
            expect(invoice.totalWithVAT).toBe(200 * EURO);
        });

        test('Credits use a discount from a payment without an invoice, on the same invoice', async () => {
            // Like in production
            const reallocate = vi
                .spyOn(PaymentReallocationService, 'reallocate')
                .mockResolvedValue(undefined);
            const buyer = await createBuyer();
            await buyCredits(buyer);
            await createUninvoicedDiscount(buyer);
            const item = await createBalance(buyer.organization, 50);

            const checkout = async (paymentMethod: PaymentMethod | undefined, proForma: boolean) =>
                await request(
                    new OrganizationCheckoutEndpoint(),
                    'POST',
                    'checkout',
                    buyer,
                    buildCheckout(buyer.organization, {
                        balances: [item],
                        paymentMethod,
                        proForma,
                    }),
                );
            for (const method of [undefined, PaymentMethod.Credits]) {
                expect(await checkout(method, true)).toMatchObject({
                    payment: { price: 30 * EURO },
                    canPayAllWithCredits: true,
                });
            }

            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            expect(await getCredits(buyer)).toBe(170 * EURO);

            // The discount is used only once
            const next = await createBalance(buyer.organization, 40);
            const { payment } = await payViaTransfer(buyer, {
                balances: [await BalanceItem.getByID(item.id, true), next],
            });
            expect(payment.price).toBe(40 * EURO);
            await setStatus(payment.id, PaymentStatus.Succeeded);
            await createInvoicesFor(await Organization.getByID(seller.id, true), {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            const invoices = await getInvoices(buyer);
            expect(invoices.reduce((sum, invoice) => sum + invoice.totalWithVAT, 0)).toBe(
                340 * EURO,
            );
            reallocate.mockRestore();
        });

        test('Paying never removes a purchase order number that was saved in the meantime', async () => {
            const { buyer, proForma } = await requestCredits();
            await request(
                new PatchProFormaInvoiceEndpoint(),
                'PATCH',
                'pro-forma-invoices/' + proForma.id,
                buyer,
                PatchProFormaInvoiceRequest.create({ purchaseOrderNumber: 'BB-5' }),
            );
            const { payment } = await pay(buyer, proForma.id, PaymentMethod.Transfer, null);
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getInvoices(buyer)).toMatchObject([{ reference: 'BB-5' }]);
        });

        test('A transfer with a discount from a payment without an invoice is on the same invoice', async () => {
            const buyer = await createBuyer();
            await createUninvoicedDiscount(buyer);
            const item = await createBalance(buyer.organization, 200);
            const { payment } = await payViaTransfer(buyer, { balances: [item] });
            expect(payment.price).toBe(180 * EURO);
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getInvoices(buyer)).toHaveLength(0);

            await createInvoicesFor(await Organization.getByID(seller.id, true), {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            expect(await getInvoices(buyer)).toMatchObject([{ totalWithVAT: 280 * EURO }]);
        });

        test('Emails the seller when a paid pro forma invoice cannot be invoiced', async () => {
            await new EmailTemplateFactory({
                type: EmailTemplateType.InvoiceGenerationErrors,
            }).create();
            await initAdmin({ organization: seller });
            const { buyer, proForma } = await requestCredits();
            const { payment } = await pay(buyer, proForma.id, PaymentMethod.Transfer, 'BB-1');
            const spy = vi
                .spyOn(InvoiceService, 'createFrom')
                .mockRejectedValue(new SimpleError({ code: 'refused', message: 'Refused' }));
            try {
                await setStatus(payment.id, PaymentStatus.Succeeded);
                const before = (await EmailMocker.transactional.getSucceededEmails()).length;
                await createInvoicesFor(await Organization.getByID(seller.id, true));
                const emails = (await EmailMocker.transactional.getSucceededEmails()).slice(before);
                expect(emails.some((e) => e.html?.includes(payment.id))).toBe(true);
            } finally {
                spy.mockRestore();
            }

            await createInvoicesFor(await Organization.getByID(seller.id, true));
            expect(await getInvoices(buyer)).toMatchObject([{ reference: 'BB-1' }]);
        });

        test('Never creates the invoice without the purchase order number after a second failure', async () => {
            const { buyer, proForma } = await requestCredits();
            const { payment } = await pay(buyer, proForma.id, PaymentMethod.Transfer, 'BB-1');
            const spy = vi
                .spyOn(InvoicePdfService, 'generatePdf')
                .mockRejectedValueOnce(new Error('Renderer unavailable'));
            await setStatus(payment.id, PaymentStatus.Succeeded);
            const later = { now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000) };
            const reload = async () => await Organization.getByID(seller.id, true);

            const missing = vi
                .spyOn(InvoiceService, 'createFrom')
                .mockRejectedValueOnce(new Error('VIES unavailable'));
            await createInvoicesFor(await reload(), later);
            missing.mockRestore();
            spy.mockRestore();
            expect(await getInvoices(buyer)).toHaveLength(0);

            await createInvoicesFor(await reload(), later);
            expect(await getInvoices(buyer)).toMatchObject([{ reference: 'BB-1' }]);
        });

        test('An existing invoice can be paid online, and via transfer again after a failure', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { balances: [item] }),
            );
            const { invoice, payment: transfer } = await convert(buyer, proForma.id, 'BB-1');

            await pay(buyer, proForma.id, PaymentMethod.Bancontact);
            expect(await Payment.getByID(transfer.id, true)).toMatchObject({
                status: PaymentStatus.Failed,
                invoiceId: null,
            });
            // Only one payment is pending
            expect((await BalanceItem.getByID(item.id, true)).pricePending).toBe(30 * EURO);

            await mollieMocker.failPayment();
            expect(await Payment.getByID(transfer.id, true)).toMatchObject({
                status: PaymentStatus.Pending,
                invoiceId: invoice.id,
            });
            expect((await BalanceItem.getByID(item.id, true)).pricePending).toBe(30 * EURO);
            expect(await list(buyer)).toEqual([proForma.id]);

            const { payment } = await pay(buyer, proForma.id, PaymentMethod.Bancontact);
            await mollieMocker.succeedPayment();
            expect((await Payment.getByID(payment.id, true)).invoiceId).toBe(invoice.id);
            expect((await Payment.getByID(transfer.id, true)).status).toBe(PaymentStatus.Failed);
            expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                pricePaid: 30 * EURO,
                priceOpen: 0,
                priceInvoiced: 30 * EURO,
            });
            expect(await list(buyer)).toEqual([]);

            // Not invoiced a second time
            await createInvoicesFor(await Organization.getByID(seller.id, true), {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            expect(await getInvoices(buyer)).toHaveLength(1);
        });

        test('Cannot be paid twice or by another organization', async () => {
            const { buyer, proForma } = await requestCredits();
            await expect(
                pay(await createBuyer(), proForma.id, PaymentMethod.Transfer),
            ).rejects.toThrow(STExpect.simpleError({ code: 'not_found' }));

            await pay(buyer, proForma.id, PaymentMethod.Bancontact);
            await mollieMocker.succeedPayment();
            for (const method of [PaymentMethod.Bancontact, PaymentMethod.Transfer]) {
                await expect(pay(buyer, proForma.id, method)).rejects.toThrow(
                    STExpect.simpleError({ code: 'already_paid' }),
                );
            }
        });
    });

    describe('Credits with another VAT', () => {
        const moveToNetherlands = async ({ organization }: { organization: Organization }) => {
            const address = Address.create({
                street: 'Demostraat',
                number: '12',
                postalCode: '1012 AB',
                city: 'Amsterdam',
                country: Country.Netherlands,
            });
            organization.meta.companies = [
                Company.create({
                    name: organization.name,
                    companyNumber: 'NL004495445B01',
                    VATNumber: 'NL004495445B01',
                    address,
                }),
            ];
            await organization.save();
        };

        const createReversedBalance = async (organization: Organization, euro: number) => {
            const item = await createBalance(organization, euro);
            item.VATExcempt = VATExcemptReason.IntraCommunityServices;
            item.VATIncluded = false;
            await item.save();
            await BalanceItemService.updatePaidAndPending([item]);
            return await BalanceItem.getByID(item.id, true);
        };

        const createBalanceWithVAT = async (
            organization: Organization,
            euro: number,
            VATPercentage: number,
        ) => {
            const item = await createBalance(organization, euro);
            item.VATPercentage = VATPercentage;
            await item.save();
            return item;
        };

        const getPriceOpen = async (item: BalanceItem) =>
            (await BalanceItem.getByID(item.id, true)).priceOpen;

        const getAccounts = async ({ organization }: { organization: Organization }) =>
            (await CreditService.getAccounts(seller, organization)).sort(
                (a, b) => b.VATPercentage - a.VATPercentage,
            );

        const withMultiPurposeCredits = async (handler: () => Promise<void>) => {
            seller.privateMeta.invoiceSettings.multiPurposeCredits = true;
            await seller.save();
            try {
                await handler();
            } finally {
                seller.privateMeta.invoiceSettings.multiPurposeCredits = false;
                await seller.save();
            }
        };

        /** Creates the invoices, and returns the invoice of what the credits paid */
        const getUsageInvoice = async (buyer: { organization: Organization }) => {
            await createInvoicesFor(await Organization.getByID(seller.id, true), {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            const structures = await AuthenticatedStructures.invoices(await getInvoices(buyer));
            const invoices = structures.filter((invoice) => invoice.hasCredits);
            expect(invoices).toHaveLength(1);
            return invoices[0];
        };

        const buildXml = async (invoiceId: string) => {
            const pdf = vi
                .spyOn(InvoicePdfService, 'downloadPdf')
                .mockResolvedValue(Buffer.from('pdf'));
            try {
                return await InvoiceXMlService.buildXml(await Invoice.getByID(invoiceId, true));
            } finally {
                pdf.mockRestore();
            }
        };

        const getLines = (invoice: InvoiceStruct) =>
            InvoicedBalanceItemStruct.sort(invoice.items).map((item) => [
                item.type,
                item.VATExcempt ?? item.VATPercentage,
                item.totalWithoutVAT,
            ]);

        const getVAT = (invoice: InvoiceStruct) =>
            Object.fromEntries(
                invoice.VATTotal.map((v) => [v.VATExcempt ?? v.VATPercentage, v.VAT]),
            );

        test('A company that bought credits with reverse charged VAT uses them for a purchase with VAT', async () => {
            const buyer = await createBuyer();
            const belgianCompanies = buyer.organization.meta.companies;
            await moveToNetherlands(buyer);
            await buyCredits(buyer);
            const [purchase] = await getInvoices(buyer);
            expect(purchase).toMatchObject({ totalWithVAT: 200 * EURO, VATTotalAmount: 0 });
            expect(await getAccounts(buyer)).toMatchObject([
                {
                    VATPercentage: 0,
                    VATExcempt: VATExcemptReason.IntraCommunityServices,
                    balance: 200 * EURO,
                },
            ]);

            // The company moves to Belgium
            buyer.organization.meta.companies = belgianCompanies;
            await buyer.organization.save();
            await createBalance(buyer.organization, 121);
            await payOutstanding(buyer);
            expect(await getCredits(buyer)).toBe(79 * EURO);

            // The VAT is due now, and paid with the credits
            const invoice = await getUsageInvoice(buyer);
            expect(invoice).toMatchObject({ totalWithVAT: 0, VATTotalAmount: 21 * EURO });
            expect(getLines(invoice)).toEqual([
                [BalanceItemType.ServiceFee, 21, 100 * EURO],
                [BalanceItemType.CreditUsage, VATExcemptReason.IntraCommunityServices, -121 * EURO],
            ]);
            const credits = invoice.items.find((i) => i.type === BalanceItemType.CreditUsage)!;
            expect(credits.description).toContain(purchase.number);

            // PEPPOL requires the country of the reverse charged VAT
            const xml = await buildXml(invoice.id);
            expect(xml).toMatch(/<cac:Delivery>[\s\S]*>NL<[\s\S]*<\/cac:Delivery>/);
            expect(xml).toContain('VATEX-EU-IC');
            expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">21.00<');
        });

        test('Multi-purpose credits have a receipt, and the VAT is due when they are used', async () => {
            await withMultiPurposeCredits(async () => {
                const buyer = await createBuyer();
                await buyCredits(buyer);
                const [purchase] = await getInvoices(buyer);
                expect(purchase).toMatchObject({
                    isReceipt: true,
                    totalWithoutVAT: 200 * EURO,
                    totalWithVAT: 200 * EURO,
                });
                const receiptHtml = await InvoicePdfService.generateHtml(purchase);
                expect(receiptHtml).toContain('artikel 22ter, § 2');

                await createBalanceWithVAT(buyer.organization, 5, 6);
                await createBalanceWithVAT(buyer.organization, 10, 12);
                await payOutstanding(buyer);
                expect(await getCredits(buyer)).toBe(185 * EURO);

                const invoice = await getUsageInvoice(buyer);
                expect(invoice).toMatchObject({ isReceipt: false, totalWithVAT: 0 });
                expect(getLines(invoice)).toEqual(
                    expect.arrayContaining([
                        [BalanceItemType.ServiceFee, 6, 4_7200],
                        [BalanceItemType.ServiceFee, 12, 8_9300],
                        [
                            BalanceItemType.CreditUsage,
                            VATExcemptReason.MultiPurposeVoucher,
                            -15 * EURO,
                        ],
                    ]),
                );
                expect(getVAT(invoice)).toEqual({ 6: 2800, 12: 1_0700, MultiPurposeVoucher: 0 });
                const credits = invoice.items.find((i) => i.type === BalanceItemType.CreditUsage)!;
                expect(credits.description).toContain(purchase.number);
            });
        });

        test('Credits with 21% VAT that pay 6% and 12% VAT correct the VAT that was paid', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const [purchase] = await getInvoices(buyer);
            await createBalanceWithVAT(buyer.organization, 5, 6);
            await createBalanceWithVAT(buyer.organization, 10, 12);
            await payOutstanding(buyer);
            expect(await getCredits(buyer)).toBe(185 * EURO);

            const invoice = await getUsageInvoice(buyer);
            expect(invoice.totalWithVAT).toBe(0);
            expect(getLines(invoice)).toEqual(
                expect.arrayContaining([
                    [BalanceItemType.ServiceFee, 6, 4_7200],
                    [BalanceItemType.ServiceFee, 12, 8_9300],
                    [BalanceItemType.CreditUsage, 21, -12_4000],
                ]),
            );
            expect(getVAT(invoice)).toEqual({ 6: 2800, 12: 1_0700, 21: -2_6000 });
            const credits = invoice.items.find((i) => i.type === BalanceItemType.CreditUsage)!;
            expect(credits.description).toContain('21');
            expect(credits.description).toContain(purchase.number);
            expect(credits.balanceItemId).not.toBeNull();

            // The purchase itself is still invoiced completely
            expect(await BalanceItem.getByID(credits.balanceItemId, true)).toMatchObject({
                priceInvoiced: 200 * EURO,
            });
        });

        test('Every purchase has its own line, and the credits with the same VAT are used first', async () => {
            const buyer = await createBuyer();
            await withMultiPurposeCredits(async () => await buyCredits(buyer));
            await buyCredits(buyer);
            await createBalance(buyer.organization, 250);
            await payOutstanding(buyer);
            expect(
                (await getAccounts(buyer)).map((account) => [
                    account.VATExcempt ?? account.VATPercentage,
                    account.balance,
                ]),
            ).toEqual([
                [21, 0],
                [VATExcemptReason.MultiPurposeVoucher, 150 * EURO],
            ]);

            const invoice = await getUsageInvoice(buyer);
            expect(getLines(invoice)).toEqual(
                expect.arrayContaining([
                    [BalanceItemType.ServiceFee, 21, 206_6100],
                    [BalanceItemType.CreditUsage, 21, -165_2900],
                    [BalanceItemType.CreditUsage, VATExcemptReason.MultiPurposeVoucher, -50 * EURO],
                ]),
            );
            expect(invoice.totalWithVAT).toBe(0);

            // One payment is one line in the history
            const { mutations } = await request(new GetCreditsEndpoint(), 'GET', 'credits', buyer);
            expect(mutations.map((m: { amount: number }) => m.amount)).toEqual(
                expect.arrayContaining([-250 * EURO, 200 * EURO, 200 * EURO]),
            );
            expect(mutations).toHaveLength(3);
        });

        test('Returned credits go back to the purchase they came from', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const paid = await createBalance(buyer.organization, 30);
            await payOutstanding(buyer);
            await createInvoicesFor(await Organization.getByID(seller.id, true), {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            await withMultiPurposeCredits(async () => await buyCredits(buyer));
            const canceled = await BalanceItem.getByID(paid.id, true);
            canceled.status = BalanceItemStatus.Canceled;
            await canceled.save();
            await BalanceItemService.updatePaidAndPending([canceled]);

            await CreditPaymentService.refundOverpaid(seller, buyer.organization);
            expect(await getAccounts(buyer)).toMatchObject([
                { VATPercentage: 21, balance: 200 * EURO },
                { VATPercentage: 0, balance: 200 * EURO },
            ]);

            // The refund is invoiced with the same VAT
            await createInvoicesFor(await Organization.getByID(seller.id, true), {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            const invoices = (
                await AuthenticatedStructures.invoices(await getInvoices(buyer))
            ).filter((invoice) => invoice.hasCredits);
            expect(invoices).toHaveLength(2);
            for (const invoice of invoices) {
                expect(getVAT(invoice)).toEqual({ 21: 0 });
                expect(invoice.totalWithVAT).toBe(0);
            }
            expect((await BalanceItem.getByID(paid.id, true)).priceInvoiced).toBe(0);
        });

        test('An invoice only has the other part to pay when credits pay a part', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 250);
            const { payment } = await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    balances: [item],
                    creditsPrice: 200 * EURO,
                    paymentMethod: PaymentMethod.Bancontact,
                }),
            );
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getCredits(buyer)).toBe(0);

            const invoice = await getUsageInvoice(buyer);
            expect(invoice).toMatchObject({
                totalWithVAT: 50 * EURO,
                totalPaymentsAmount: 50 * EURO,
            });
            expect(invoice.payments).toHaveLength(2);
            expect(getLines(invoice)).toEqual([
                [BalanceItemType.ServiceFee, 21, 206_6100],
                [BalanceItemType.CreditUsage, 21, -165_2900],
            ]);
        });

        test('Many small payments with credits fit on one invoice', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            for (let i = 0; i < 12; i++) {
                const item = await createBalance(buyer.organization, 1);
                item.unitPrice = 1_0100;
                item.VATIncluded = false;
                await item.save();
                await BalanceItemService.updatePaidAndPending([item]);
                await payOutstanding(buyer);
            }
            const invoice = await getUsageInvoice(buyer);
            expect(invoice.totalWithVAT).toBe(0);
            expect(invoice.payments).toHaveLength(12);
        });

        test('Credits cannot pay amounts without a VAT rate', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 40);
            item.VATPercentage = null;
            await item.save();
            await payOutstanding(buyer);
            expect(await getPriceOpen(item)).toBe(40 * EURO);
            await expect(
                CreditPaymentService.pay({
                    balanceItems: new Map([[item, 40 * EURO]]),
                    customer: PaymentCustomer.create({}),
                    sellingOrganization: seller,
                    payingOrganization: buyer.organization,
                }),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_payment_method' }));
        });

        test('The credits on an invoice cannot be changed', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            await createBalance(buyer.organization, 30);
            await payOutstanding(buyer);
            const payment = await Payment.select()
                .where('payingOrganizationId', buyer.organization.id)
                .where('method', PaymentMethod.Credits)
                .first(true);
            const build = async () => {
                const invoice = InvoiceStruct.create({
                    seller: seller.meta.companies[0],
                    customer: payment.customer!,
                    payments: await AuthenticatedStructures.paymentsGeneral([payment], false),
                });
                invoice.buildFromPayments();
                return invoice;
            };
            const wrongVAT = await build();
            wrongVAT.items.find((i) => i.type === BalanceItemType.CreditUsage)!.VATPercentage = 6;
            const withoutCredits = await build();
            withoutCredits.payments[0].creditUsages = [];
            withoutCredits.items = withoutCredits.items.filter(
                (i) => i.type !== BalanceItemType.CreditUsage,
            );
            const organization = await Organization.getByID(seller.id, true);
            for (const invoice of [wrongVAT, withoutCredits]) {
                await expect(InvoiceService.createFrom(organization, invoice)).rejects.toThrow();
            }
            expect(await InvoiceService.createFrom(organization, await build())).toMatchObject({
                totalWithVAT: 0,
            });
        });

        test('PEPPOL gets a multi-purpose voucher as an amount that is already paid', async () => {
            await withMultiPurposeCredits(async () => {
                const buyer = await createBuyer();
                await buyCredits(buyer);
                await createBalanceWithVAT(buyer.organization, 5, 6);
                await payOutstanding(buyer);
                const { id } = await getUsageInvoice(buyer);
                const xml = await buildXml(id);
                expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="EUR">5.00<');
                expect(xml).toContain('<cbc:PrepaidAmount currencyID="EUR">5.00<');
                expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">0<');
                expect(xml.match(/<cac:InvoiceLine>/g)).toHaveLength(1);
                expect(xml).not.toContain('<cbc:ID>O</cbc:ID>');
            });
        });

        test('Multi-purpose credits are bought separately, because they have a receipt', async () => {
            await withMultiPurposeCredits(async () => {
                const buyer = await createBuyer();
                const item = await createBalance(buyer.organization, 100);
                const checkout = buildCheckout(buyer.organization, {
                    credits: 200 * EURO,
                    balances: [item],
                });
                await expect(createProForma(buyer, checkout)).rejects.toThrow(
                    STExpect.simpleError({ code: 'unavailable' }),
                );

                // An invoiced discount stays available for something else
                const { payment } = await payViaTransfer(buyer, { balances: [item] });
                await setStatus(payment.id, PaymentStatus.Succeeded);
                await invoiceLater();
                const lowered = await BalanceItem.getByID(item.id, true);
                lowered.unitPrice = 80 * EURO;
                await lowered.save();
                await BalanceItemService.updatePaidAndPending([lowered]);
                expect(BalanceItemService.getInvoicedDiscount(lowered)).toBe(20 * EURO);
                const { invoice } = await createProForma(
                    buyer,
                    buildCheckout(buyer.organization, { credits: 200 * EURO }),
                );
                expect(invoice.totalWithVAT).toBe(200 * EURO);
            });
        });

        test('Requested credits are pending until they are paid', async () => {
            const buyer = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            expect(proForma.credits).toBe(200 * EURO);
            const get = async () =>
                await request(new GetCreditsEndpoint(), 'GET', 'credits', buyer);
            expect(await get()).toMatchObject({
                balance: 0,
                pendingBalance: 200 * EURO,
                mutations: [],
            });
            const [{ balanceItemId }] = proForma.invoice.items;
            expect(await BalanceItem.getByID(balanceItemId, true)).toMatchObject({
                status: BalanceItemStatus.Hidden,
                priceOpen: 0,
            });
            const getMutations = async () =>
                await CreditMutation.select().where('balanceItemId', balanceItemId).fetch();
            expect(await getMutations()).toMatchObject([{ amount: 200 * EURO, validAt: null }]);

            const { payment } = await convert(buyer, proForma.id, 'BB-1');
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getMutations()).toMatchObject([
                { amount: 200 * EURO, validAt: expect.any(Date) },
            ]);
            expect(await get()).toMatchObject({ balance: 200 * EURO, pendingBalance: 0 });

            const canceled = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 300 * EURO }),
            );
            expect(await get()).toMatchObject({ pendingBalance: 300 * EURO });
            await cancel(buyer, canceled.id);
            expect(await get()).toMatchObject({ balance: 200 * EURO, pendingBalance: 0 });
        });
    });

    describe('Money that was not received', () => {
        const createPendingPayment = async (item: BalanceItem, price: number) => {
            const payment = new Payment();
            payment.organizationId = seller.id;
            payment.payingOrganizationId = item.payingOrganizationId;
            payment.method = PaymentMethod.Bancontact;
            payment.status = PaymentStatus.Pending;
            payment.price = price;
            await payment.save();
            const balanceItemPayment = new BalanceItemPayment();
            balanceItemPayment.organizationId = seller.id;
            balanceItemPayment.balanceItemId = item.id;
            balanceItemPayment.paymentId = payment.id;
            balanceItemPayment.price = price;
            await balanceItemPayment.save();
            await BalanceItemService.updatePaidAndPending([item]);
            return payment;
        };

        const buyCreditsDirectly = async (
            buyer: { organization: Organization; token: Token },
            balances: BalanceItem[] = [],
        ) =>
            await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    credits: 200 * EURO,
                    balances,
                    paymentMethod: PaymentMethod.Bancontact,
                }).patch({
                    redirectUrl: new URL('https://example.com/redirect'),
                    cancelUrl: new URL('https://example.com/cancel'),
                }),
            );

        const payOnline = async (
            buyer: { organization: Organization; token: Token },
            item: BalanceItem,
            creditsPrice = 0,
        ) =>
            await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    balances: [await BalanceItem.getByID(item.id, true)],
                    paymentMethod: PaymentMethod.Bancontact,
                    creditsPrice,
                }),
            );

        const getPurchase = async (buyer: { organization: Organization }) =>
            await BalanceItem.select()
                .where('payingOrganizationId', buyer.organization.id)
                .where('type', BalanceItemType.CreditPurchase)
                .first(true);

        const cancelBalance = async (item: BalanceItem) => {
            const canceled = await BalanceItem.getByID(item.id, true);
            canceled.status = BalanceItemStatus.Canceled;
            await canceled.save();
            await BalanceItemService.updatePaidAndPending([canceled]);
        };

        const countWithoutInvoice = async (buyer: { organization: Organization }) =>
            (
                await Payment.select()
                    .where('payingOrganizationId', buyer.organization.id)
                    .where('status', PaymentStatus.Succeeded)
                    .where('invoiceId', null)
                    .fetch()
            ).length;

        test('An unfinished online payment cannot be used to buy credits', async () => {
            const buyer = await createBuyer();
            // Like a package that is bought, but never paid
            const item = await createBalance(buyer.organization, 200);
            item.status = BalanceItemStatus.Hidden;
            await item.save();
            await createPendingPayment(item, 200 * EURO);
            const hidden = await BalanceItem.getByID(item.id, true);
            expect(hidden.priceOpen).toBe(-200 * EURO);

            await expect(buyCreditsDirectly(buyer, [hidden])).rejects.toThrow(
                STExpect.simpleError({ code: 'balance_changed' }),
            );
            await expect(
                createProForma(
                    buyer,
                    buildCheckout(buyer.organization, { credits: 400 * EURO, balances: [hidden] }),
                ),
            ).rejects.toThrow(STExpect.simpleError({ code: 'balance_changed' }));
            expect(await getCredits(buyer)).toBe(0);
        });

        test.each([false, true])(
            'A canceled item with a pending payment is no discount on credits (selected: %s)',
            async (selected) => {
                const buyer = await createBuyer();
                const item = await createBalance(buyer.organization, 200);
                await createPendingPayment(item, 200 * EURO);
                item.status = BalanceItemStatus.Canceled;
                await item.save();
                await BalanceItemService.updatePaidAndPending([item]);
                const canceled = await BalanceItem.getByID(item.id, true);
                expect(canceled.priceOpen).toBe(-200 * EURO);

                const { payment } = await buyCreditsDirectly(buyer, selected ? [canceled] : []);
                expect(payment.price).toBe(200 * EURO);
                expect(await getCredits(buyer)).toBe(0);
            },
        );

        test('A purchase that is paid twice is a discount, and never extra credits', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const [purchase] = await BalanceItem.select()
                .where('payingOrganizationId', buyer.organization.id)
                .fetch();
            const second = await createPendingPayment(purchase, 200 * EURO);
            await setStatus(second.id, PaymentStatus.Succeeded);
            await QueueHandler.awaitAll();
            expect(await getCredits(buyer)).toBe(200 * EURO);

            // Only pays what is due after the discount
            await createBalance(buyer.organization, 250);
            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            expect(await getCredits(buyer)).toBe(150 * EURO);
        });

        test('Credits of a purchase that the seller cancels cannot be used anymore', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const [purchase] = await BalanceItem.select()
                .where('payingOrganizationId', buyer.organization.id)
                .fetch();
            purchase.status = BalanceItemStatus.Canceled;
            await purchase.save();
            await BalanceItemService.updatePaidAndPending([purchase]);

            const item = await createBalance(buyer.organization, 30);
            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            expect(await getCredits(buyer)).toBe(0);
            expect((await BalanceItem.getByID(item.id, true)).priceOpen).toBe(30 * EURO);
        });

        test('A purchase that is paid twice is invoiced together with the payment that got the discount', async () => {
            // Like in production
            const reallocate = vi
                .spyOn(PaymentReallocationService, 'reallocate')
                .mockResolvedValue(undefined);
            const buyer = await createBuyer();
            await buyCreditsDirectly(buyer);
            await mollieMocker.succeedPayment();
            const purchase = await getPurchase(buyer);
            const second = await createPendingPayment(purchase, 200 * EURO);
            second.customer = PaymentCustomer.create({
                company: buyer.organization.meta.companies[0],
            });
            await second.save();
            await setStatus(second.id, PaymentStatus.Succeeded);
            await QueueHandler.awaitAll();

            const item = await createBalance(buyer.organization, 250);
            const { payment } = await payOnline(buyer, item);
            expect(payment.price).toBe(50 * EURO);
            await mollieMocker.succeedPayment();
            await invoiceLater();
            expect(await getInvoices(buyer)).toMatchObject([{ totalWithVAT: 450 * EURO }]);
            reallocate.mockRestore();
        });

        test('Credits are not bought with a discount from a payment without an invoice', async () => {
            // Like in production
            const reallocate = vi
                .spyOn(PaymentReallocationService, 'reallocate')
                .mockResolvedValue(undefined);
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 50);
            await payOnline(buyer, item);
            await mollieMocker.succeedPayment();
            await cancelBalance(item);

            const { payment } = await buyCreditsDirectly(buyer);
            expect(payment.price).toBe(200 * EURO);
            await mollieMocker.succeedPayment();
            await createBalance(buyer.organization, 60);
            await payOutstanding(buyer);
            await invoiceLater();
            const invoices = await getInvoices(buyer);
            // The discount of 50 is used now, so the credits only pay 10
            expect(await getCredits(buyer)).toBe(190 * EURO);
            expect(invoices.map((invoice) => invoice.totalWithVAT).sort((a, b) => a - b)).toEqual([
                50 * EURO,
                200 * EURO,
            ]);
            expect(await countWithoutInvoice(buyer)).toBe(0);
            reallocate.mockRestore();
        });

        test('A refund of something that was paid together with credits is on the invoice of the credits', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 50);
            const { payment } = await buyCreditsDirectly(buyer, [item]);
            expect(payment.price).toBe(250 * EURO);
            await mollieMocker.succeedPayment();
            await cancelBalance(item);
            const refund = await createPendingPayment(item, -50 * EURO);
            refund.type = PaymentType.Refund;
            refund.customer = PaymentCustomer.create({
                company: buyer.organization.meta.companies[0],
            });
            await refund.save();
            await setStatus(refund.id, PaymentStatus.Succeeded);

            await invoiceLater();
            expect(await getInvoices(buyer)).toMatchObject([{ totalWithVAT: 200 * EURO }]);
            expect(await countWithoutInvoice(buyer)).toBe(0);
        });

        test('Used credits without an invoice wait for it, without blocking other payments', async () => {
            const buyer = await createBuyer();
            const { payment } = await buyCreditsDirectly(buyer);
            await mollieMocker.succeedPayment();
            await createBalance(buyer.organization, 60);
            await payOutstanding(buyer);
            await setStatus(payment.id, PaymentStatus.Failed);

            const item = await createBalance(buyer.organization, 70);
            await payOnline(buyer, item);
            await mollieMocker.succeedPayment();
            await invoiceLater();
            expect(await getInvoices(buyer)).toMatchObject([{ totalWithVAT: 70 * EURO }]);
            expect(await countWithoutInvoice(buyer)).toBe(1);

            // The credits are paid after all
            await payOnline(buyer, await getPurchase(buyer));
            await mollieMocker.succeedPayment();
            await invoiceLater();
            const invoices = await getInvoices(buyer);
            expect(invoices.map((i) => i.totalWithVAT).sort((a, b) => a - b)).toEqual([
                0,
                70 * EURO,
                200 * EURO,
            ]);
            expect(await countWithoutInvoice(buyer)).toBe(0);
        });

        test('Credits are not invoiced while the other part is not paid', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 250);
            const { payment } = await payOnline(buyer, item, 200 * EURO);
            const reserved = await Payment.select()
                .where('payingOrganizationId', buyer.organization.id)
                .where('method', PaymentMethod.Credits)
                .first(true);
            expect(reserved.status).toBe(PaymentStatus.Pending);
            const invoice = InvoiceStruct.create({
                seller: seller.meta.companies[0],
                customer: reserved.customer!,
                payments: await AuthenticatedStructures.paymentsGeneral([reserved], false),
            });
            invoice.buildFromPayments();
            await expect(
                InvoiceService.createFrom(await Organization.getByID(seller.id, true), invoice),
            ).rejects.toThrow(STExpect.simpleError({ code: 'pending_credits' }));

            await setStatus(payment.id, PaymentStatus.Failed);
            expect(await getCredits(buyer)).toBe(200 * EURO);
        });

        test('A payment with credits that was interrupted is repaired', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const createInterrupted = async (status: PaymentStatus) => {
                const item = await createBalance(buyer.organization, 30);
                const payment = await createPendingPayment(item, 30 * EURO);
                payment.method = PaymentMethod.Credits;
                payment.status = status;
                payment.createdAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
                await payment.save();
                await BalanceItemService.updatePaidAndPending([item]);
                return { item, payment };
            };
            const created = await createInterrupted(PaymentStatus.Created);
            const succeeded = await createInterrupted(PaymentStatus.Succeeded);
            // Canceled, but the credits were not returned yet
            const failed = await createInterrupted(PaymentStatus.Failed);
            const account = (await CreditService.getAccounts(seller, buyer.organization))[0];
            await CreditService.use(failed.payment, [failed.item]);
            account.balance = 999 * EURO;
            await account.save();

            await useCredits({
                organizationId: seller.id,
                payingOrganizationId: buyer.organization.id,
            });
            expect((await Payment.getByID(created.payment.id, true)).status).toBe(
                PaymentStatus.Failed,
            );
            for (const { item } of [created, succeeded, failed]) {
                expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                    pricePaid: 30 * EURO,
                    priceOpen: 0,
                });
            }
            expect(await getCredits(buyer)).toBe(110 * EURO);
        });

        test('Credits are not returned because of a pending payment', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 30);
            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            await createPendingPayment(item, 30 * EURO);
            await CreditPaymentService.refundOverpaid(seller, buyer.organization);
            expect(await getCredits(buyer)).toBe(170 * EURO);
        });

        test('The same discount cannot be used for two purchases at the same time', async () => {
            const buyer = await createBuyer();
            const paid = await createBalance(buyer.organization, 200);
            const { payment } = await payViaTransfer(buyer, { balances: [paid] });
            await setStatus(payment.id, PaymentStatus.Succeeded);
            const canceled = await BalanceItem.getByID(paid.id, true);
            canceled.status = BalanceItemStatus.Canceled;
            await canceled.save();
            await BalanceItemService.updatePaidAndPending([canceled]);

            const results = await Promise.all([
                buyCreditsDirectly(buyer),
                buyCreditsDirectly(buyer),
                buyCreditsDirectly(buyer),
            ]);
            expect(results.map((r) => r.payment.price).sort((a, b) => a - b)).toEqual([
                0,
                200 * EURO,
                200 * EURO,
            ]);
            expect(await getCredits(buyer)).toBe(200 * EURO);
        });

        test('Credits do not pay with a discount from a pending payment', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const pending = await createBalance(buyer.organization, 50);
            await createPendingPayment(pending, 50 * EURO);
            const canceled = await BalanceItem.getByID(pending.id, true);
            canceled.status = BalanceItemStatus.Canceled;
            await canceled.save();
            await BalanceItemService.updatePaidAndPending([canceled]);
            await createBalance(buyer.organization, 150);

            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            expect(await getCredits(buyer)).toBe(50 * EURO);
        });

        test('Spent credits are owed again when their payment is reversed before the invoice', async () => {
            const buyer = await createBuyer();
            const { payment } = await buyCreditsDirectly(buyer);
            await mollieMocker.succeedPayment();
            await createBalance(buyer.organization, 60);
            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            expect(await getCredits(buyer)).toBe(140 * EURO);

            await setStatus(payment.id, PaymentStatus.Failed);
            expect(await getCredits(buyer)).toBe(-60 * EURO);
            const [purchase] = await BalanceItem.select()
                .where('payingOrganizationId', buyer.organization.id)
                .where('type', BalanceItemType.CreditPurchase)
                .fetch();
            expect(purchase).toMatchObject({
                status: BalanceItemStatus.Due,
                priceOpen: 200 * EURO,
            });
        });

        test('Credits are never owed after a failed invoice', async () => {
            const buyer = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const spy = vi
                .spyOn(InvoicePdfService, 'generatePdf')
                .mockRejectedValueOnce(new Error('Renderer unavailable'));
            await expect(convert(buyer, proForma.id, 'BB-1')).rejects.toThrow(
                'Renderer unavailable',
            );
            spy.mockRestore();
            await cancel(buyer, proForma.id);

            const [purchase] = await BalanceItem.select()
                .where('payingOrganizationId', buyer.organization.id)
                .fetch();
            expect(purchase).toMatchObject({
                status: BalanceItemStatus.Hidden,
                priceOpen: 0,
                priceInvoiced: 0,
            });
        });

        test('Returns credits when the feature is turned off', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 30);
            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            buyer.organization.privateMeta.featureFlags = [];
            await buyer.organization.save();
            const canceled = await BalanceItem.getByID(item.id, true);
            canceled.status = BalanceItemStatus.Canceled;
            await canceled.save();
            await BalanceItemService.updatePaidAndPending([canceled]);

            // The credits were already invoiced, so they can't be a discount on this payment
            const next = await createBalance(buyer.organization, 50);
            const { payment } = await payViaTransfer(buyer, { balances: [next] });
            expect(payment.price).toBe(50 * EURO);
        });

        test('Going back to the payment step works when the credits are used up', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const response = await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    balances: [item],
                    paymentMethod: PaymentMethod.Credits,
                    proForma: true,
                }),
            );
            expect(response).toMatchObject({ creditsBalance: 0, usableCreditsPrice: 0 });
        });
    });

    describe('Switching between a transfer and an online payment', () => {
        /** An invoice with a transfer that is replaced by a pending online payment */
        const payInvoiceOnline = async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { balances: [item] }),
            );
            const { invoice, payment: transfer } = await convert(buyer, proForma.id, 'BB-1');
            const { payment: online } = await pay(buyer, proForma.id, PaymentMethod.Bancontact);
            return { buyer, item, proForma, invoice, transfer, online };
        };

        test('Receiving the transfer cancels the online payment', async () => {
            const { buyer, invoice, transfer, online } = await payInvoiceOnline();
            await setStatus(transfer.id, PaymentStatus.Succeeded);
            await vi.waitFor(async () => {
                expect((await Payment.getByID(online.id, true)).status).toBe(PaymentStatus.Failed);
            });
            await QueueHandler.awaitAll();
            expect(await Payment.getByID(transfer.id, true)).toMatchObject({
                status: PaymentStatus.Succeeded,
                invoiceId: invoice.id,
            });
            expect(await list(buyer)).toEqual([]);
        });

        test('A double payment is not hidden on the same invoice', async () => {
            const { invoice, transfer, online } = await payInvoiceOnline();
            await setStatus(transfer.id, PaymentStatus.Succeeded);
            await QueueHandler.awaitAll();
            await setStatus(online.id, PaymentStatus.Succeeded);
            expect((await Payment.getByID(transfer.id, true)).invoiceId).toBe(invoice.id);
            expect((await Payment.getByID(online.id, true)).invoiceId).toBeNull();
        });

        test('An online payment that succeeds late replaces the transfer again', async () => {
            const { item, invoice, transfer, online } = await payInvoiceOnline();
            await setStatus(online.id, PaymentStatus.Failed);
            await setStatus(online.id, PaymentStatus.Succeeded);
            expect(await Payment.getByID(transfer.id, true)).toMatchObject({
                status: PaymentStatus.Failed,
                invoiceId: null,
            });
            expect((await Payment.getByID(online.id, true)).invoiceId).toBe(invoice.id);
            expect((await BalanceItem.getByID(item.id, true)).priceOpen).toBe(0);
        });

        test('The invoice can still be paid when restoring the transfer was interrupted', async () => {
            const { buyer, proForma, invoice, transfer } = await payInvoiceOnline();
            const original = PaymentService.handlePaymentStatusUpdate.bind(PaymentService);
            const spy = vi
                .spyOn(PaymentService, 'handlePaymentStatusUpdate')
                .mockImplementation(async (update) => {
                    if (update.payment.id === transfer.id) {
                        throw new Error('Interrupted');
                    }
                    await original(update);
                });
            await mollieMocker.failPayment();
            spy.mockRestore();

            const { payment } = await pay(buyer, proForma.id, PaymentMethod.Transfer);
            expect(payment).toMatchObject({ id: transfer.id, invoiceId: invoice.id });
            expect((await Payment.getByID(transfer.id, true)).status).toBe(PaymentStatus.Pending);
        });

        test('The transfer is restored when replacing it was interrupted', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const { payment: transfer, proFormaInvoice } = await payViaTransfer(buyer, {
                balances: [item],
            });
            const original = PaymentService.handlePaymentStatusUpdate.bind(PaymentService);
            const spy = vi
                .spyOn(PaymentService, 'handlePaymentStatusUpdate')
                .mockImplementationOnce(async (update) => {
                    await original(update);
                    throw new Error('Interrupted');
                });
            await expect(pay(buyer, proFormaInvoice.id, PaymentMethod.Bancontact)).rejects.toThrow(
                'Interrupted',
            );
            spy.mockRestore();
            expect((await Payment.getByID(transfer.id, true)).status).toBe(PaymentStatus.Pending);
            expect(await list(buyer)).toEqual([proFormaInvoice.id]);
        });

        test('Keeps an invoice that the seller created for the transfer', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, { balances: [item] });
            const transfer = await Payment.getByID(payment.id, true);
            const struct = InvoiceStruct.create({
                seller: proFormaInvoice.invoice.seller,
                customer: proFormaInvoice.invoice.customer,
                payments: await AuthenticatedStructures.paymentsGeneral([transfer], false),
            });
            struct.buildFromPayments();
            const invoice = await InvoiceService.createFrom(seller, struct, {
                payments: [transfer],
            });

            await pay(buyer, proFormaInvoice.id, PaymentMethod.Bancontact);
            await mollieMocker.failPayment();
            expect(await Payment.getByID(transfer.id, true)).toMatchObject({
                status: PaymentStatus.Pending,
                invoiceId: invoice.id,
            });

            const { payment: online } = await pay(
                buyer,
                proFormaInvoice.id,
                PaymentMethod.Bancontact,
            );
            await mollieMocker.succeedPayment();
            expect((await Payment.getByID(online.id, true)).invoiceId).toBe(invoice.id);
            expect(await getInvoices(buyer)).toHaveLength(1);
        });

        test('Receiving the transfer while the online payment starts cancels that payment', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const { payment: transfer, proFormaInvoice } = await payViaTransfer(buyer, {
                balances: [item],
            });
            const original = PaymentService.createPayment.bind(PaymentService);
            const spy = vi
                .spyOn(PaymentService, 'createPayment')
                .mockImplementationOnce(async (options) => {
                    const result = await original(options);
                    await setStatus(transfer.id, PaymentStatus.Succeeded);
                    return result;
                });
            await expect(pay(buyer, proFormaInvoice.id, PaymentMethod.Bancontact)).rejects.toThrow(
                STExpect.simpleError({ code: 'already_paid' }),
            );
            spy.mockRestore();
            const payments = await Payment.select()
                .where('payingOrganizationId', buyer.organization.id)
                .fetch();
            expect(payments.map((p) => [p.method, p.status]).sort()).toEqual([
                [PaymentMethod.Bancontact, PaymentStatus.Failed],
                [PaymentMethod.Transfer, PaymentStatus.Succeeded],
            ]);
        });

        test('A late online payment keeps the invoice that the seller created', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, { balances: [item] });
            const { payment: online } = await pay(
                buyer,
                proFormaInvoice.id,
                PaymentMethod.Bancontact,
            );
            await mollieMocker.failPayment();
            const transfer = await Payment.getByID(payment.id, true);
            const struct = InvoiceStruct.create({
                seller: proFormaInvoice.invoice.seller,
                customer: proFormaInvoice.invoice.customer,
                payments: await AuthenticatedStructures.paymentsGeneral([transfer], false),
            });
            struct.buildFromPayments();
            const invoice = await InvoiceService.createFrom(seller, struct, {
                payments: [transfer],
            });

            await setStatus(online.id, PaymentStatus.Succeeded);
            expect((await Payment.getByID(online.id, true)).invoiceId).toBe(invoice.id);
        });

        test('A purchase order number is never saved while the invoice is created', async () => {
            const buyer = await createBuyer();
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, {
                credits: 200 * EURO,
            });
            const original = InvoiceService.validateCustomer.bind(InvoiceService);
            let started = () => {};
            const creating = new Promise<void>((resolve) => (started = resolve));
            const spy = vi
                .spyOn(InvoiceService, 'validateCustomer')
                .mockImplementationOnce(async (invoice) => {
                    started();
                    await new Promise((resolve) => setTimeout(resolve, 200));
                    await original(invoice);
                });
            const received = setStatus(payment.id, PaymentStatus.Succeeded);
            await creating;
            await expect(
                request(
                    new PatchProFormaInvoiceEndpoint(),
                    'PATCH',
                    'pro-forma-invoices/' + proFormaInvoice.id,
                    buyer,
                    PatchProFormaInvoiceRequest.create({ purchaseOrderNumber: 'BB-1' }),
                ),
            ).rejects.toThrow(STExpect.simpleError({ code: 'already_converted' }));
            await received;
            spy.mockRestore();
        });

        test('Receiving the transfer while the invoice is created gives one invoice', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 30);
            const { payment, proFormaInvoice } = await payViaTransfer(buyer, { balances: [item] });
            const original = InvoiceService.validateCustomer.bind(InvoiceService);
            const spy = vi
                .spyOn(InvoiceService, 'validateCustomer')
                .mockImplementation(async (invoice) => {
                    await new Promise((resolve) => setTimeout(resolve, 100));
                    await original(invoice);
                });
            await Promise.allSettled([
                convert(buyer, proFormaInvoice.id, 'BB-1'),
                setStatus(payment.id, PaymentStatus.Succeeded),
            ]);
            spy.mockRestore();
            const invoices = await getInvoices(buyer);
            expect(invoices).toHaveLength(1);
            expect((await Payment.getByID(payment.id, true)).invoiceId).toBe(invoices[0].id);
        });
    });

    test('Numbers stay unique when the seller restarts the invoice numbers every year', async () => {
        const settings = seller.privateMeta.invoiceSettings;
        const buyer = await createBuyer();
        const checkout = () => buildCheckout(buyer.organization, { credits: 200 * EURO });
        const previous = await ProFormaInvoice.getByID(
            (await createProForma(buyer, checkout())).id,
            true,
        );
        try {
            seller.privateMeta.invoiceSettings = settings.clone();
            seller.privateMeta.invoiceSettings.resetMonth = 1;
            seller.privateMeta.invoiceSettings.prefixYear = false;
            await seller.save();
            for (const proForma of await ProFormaInvoice.select()
                .where('organizationId', seller.id)
                .fetch()) {
                proForma.createdAt = new Date(proForma.createdAt.getTime() - 400 * 86_400_000);
                await proForma.save();
            }
            const next = await createProForma(buyer, checkout());
            expect(next.number).not.toBe(previous.number);
        } finally {
            seller.privateMeta.invoiceSettings = settings;
            await seller.save();
        }
    });

    test('Keeps the company of the pro forma invoice when the settings change', async () => {
        const buyer = await createBuyer();
        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { credits: 200 * EURO }),
        );
        const name = buyer.organization.meta.companies[0].name;
        buyer.organization.meta.companies[0].name = 'New name';
        await buyer.organization.save();

        const { invoice } = await convert(buyer, proForma.id, 'BB-1');
        expect(invoice.customer.company.name).toBe(name);
    });

    test('Transfers require a company number, also without credits', async () => {
        const buyer = await createBuyer({ companyNumber: null, enabled: false });
        const item = await createBalance(buyer.organization, 30);
        await expect(payViaTransfer(buyer, { balances: [item] })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_payment_method' }),
        );
    });

    test('Other platforms only follow the settings of the payment method for transfers', async () => {
        TestUtils.setEnvironment('userMode', 'platform');
        const buyer = await createBuyer({ companyNumber: null, enabled: false });
        const checkout = async () => {
            const item = await createBalance(buyer.organization, 30);
            return (await payViaTransfer(buyer, { balances: [item] })).payment;
        };
        const { paymentMethodSettings } = seller.meta.registrationPaymentConfiguration;
        const settings = PaymentMethodSettings.create({});
        paymentMethodSettings.set(PaymentMethod.Transfer, settings);
        try {
            for (const companiesOnly of [false, true]) {
                settings.companiesOnly = companiesOnly;
                await seller.save();
                expect((await checkout()).method).toBe(PaymentMethod.Transfer);
            }

            settings.minimumAmount = 50 * EURO;
            await seller.save();
            await expect(checkout()).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_payment_method' }),
            );
        } finally {
            paymentMethodSettings.delete(PaymentMethod.Transfer);
            await seller.save();
        }
    });

    test('Transfers and pro forma invoices require a company number', async () => {
        const buyer = await createBuyer({ companyNumber: null });
        const item = await createBalance(buyer.organization, 30);
        await expect(
            createProForma(buyer, buildCheckout(buyer.organization, { balances: [item] })),
        ).rejects.toThrow(STExpect.simpleError({ code: 'missing_company_number' }));
        await expect(payViaTransfer(buyer, { balances: [item] })).rejects.toThrow(
            STExpect.simpleError({ code: 'invalid_payment_method' }),
        );
    });

    test('Mentions on the pro forma invoice and the invoice what the credits are for', async () => {
        const buyer = await createBuyer();
        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, {
                credits: 200 * EURO,
                creditPurposes: [
                    CreditPurpose.Members,
                    CreditPurpose.Tickets,
                    CreditPurpose.Webshops,
                ],
            }),
        );
        const description =
            'Vooraf betaald tegoed voor ticketverkoop, webshops en ledenadministratie';
        expect(proForma.invoice.items[0].description).toBe(description);
        expect(
            await InvoicePdfService.generateProFormaHtml(
                await ProFormaInvoice.getByID(proForma.id, true),
            ),
        ).toContain(description);

        const { invoice } = await convert(buyer, proForma.id, 'BB-1');
        expect(
            await InvoicePdfService.generateHtml(await Invoice.getByID(invoice.id, true)),
        ).toContain(description);
    });

    test('Numbers continue when they get an extra digit in the same second', async () => {
        const organization = await Organization.getByID(seller.id, true);
        const settings = organization.privateMeta.invoiceSettings;
        const { padZeroLength } = settings;
        settings.padZeroLength = 1;
        await organization.save();
        try {
            const buyer = await createBuyer();
            const request = async () =>
                await createProForma(
                    buyer,
                    buildCheckout(buyer.organization, { credits: 200 * EURO }),
                );
            const first = await ProFormaInvoice.getByID((await request()).id, true);
            const second = await ProFormaInvoice.getByID((await request()).id, true);
            const prefix = first.number.replace(/\d+$/, '');
            const createdAt = new Date(Date.now() + 60 * 1000);
            createdAt.setMilliseconds(0);
            for (const [model, number] of [
                [first, 99999],
                [second, 100000],
            ] as const) {
                model.number = prefix + number;
                model.createdAt = createdAt;
                await model.save();
            }
            expect((await request()).number).toBe(prefix + 100001);
        } finally {
            await ProFormaInvoice.delete().where('organizationId', seller.id);
            settings.padZeroLength = padZeroLength;
            await organization.save();
        }
    });

    test('Every pro forma invoice gets its own number', async () => {
        const buyer = await createBuyer();
        const checkout = () => buildCheckout(buyer.organization, { credits: 200 * EURO });
        const numbers = (
            await Promise.all([
                createProForma(buyer, checkout()),
                createProForma(buyer, checkout()),
                createProForma(buyer, checkout()),
            ])
        ).map((p) => parseInt(p.number.replace(/\D/g, '')));
        numbers.sort((a, b) => a - b);
        expect(numbers[1]).toBe(numbers[0] + 1);
        expect(numbers[2]).toBe(numbers[0] + 2);
    });

    test('A pro forma invoice cannot be converted after its amounts were paid in another way', async () => {
        const buyer = await createBuyer();
        const item = await createBalance(buyer.organization, 30);
        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { balances: [item] }),
        );

        await request(
            new OrganizationCheckoutEndpoint(),
            'POST',
            'checkout',
            buyer,
            buildCheckout(buyer.organization, {
                balances: [item],
                paymentMethod: PaymentMethod.Transfer,
            }),
        );

        await expect(convert(buyer, proForma.id, 'BB-1')).rejects.toThrow(
            STExpect.simpleError({ code: 'balance_changed' }),
        );
        expect((await ProFormaInvoice.getByID(proForma.id, true)).transferPaymentId).toBeNull();
    });

    test('A failed invoice can be retried without a second payment', async () => {
        const buyer = await createBuyer();
        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { credits: 200 * EURO }),
        );

        const spy = vi
            .spyOn(InvoicePdfService, 'generatePdf')
            .mockRejectedValueOnce(new Error('Renderer unavailable'));
        await expect(convert(buyer, proForma.id, 'BB-1')).rejects.toThrow('Renderer unavailable');
        spy.mockRestore();
        expect(
            await request(new GetProFormaInvoicesEndpoint(), 'GET', 'pro-forma-invoices', buyer),
        ).toHaveLength(1);

        const { invoice } = await convert(buyer, proForma.id, 'BB-1');
        expect(invoice.number).not.toBeNull();
        expect(
            await Payment.select().where('payingOrganizationId', buyer.organization.id).fetch(),
        ).toHaveLength(1);
    });

    test('Requires a company that can be invoiced', async () => {
        const buyer = await createBuyer();
        buyer.organization.meta.companies = [
            Company.create({
                name: 'Invalid',
                companyNumber: '0123456789',
                address: buyer.organization.address,
            }),
        ];
        await buyer.organization.save();
        await expect(
            createProForma(buyer, buildCheckout(buyer.organization, { credits: 200 * EURO })),
        ).rejects.toThrow('0123456789');
    });

    test('A canceled pro forma invoice is no longer listed and cannot be converted', async () => {
        const buyer = await createBuyer();
        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { credits: 200 * EURO }),
        );
        await cancel(buyer, proForma.id);
        expect(
            await request(new GetProFormaInvoicesEndpoint(), 'GET', 'pro-forma-invoices', buyer),
        ).toHaveLength(0);
        await expect(convert(buyer, proForma.id, 'BB-1')).rejects.toThrow(
            STExpect.simpleError({ code: 'not_found' }),
        );
    });

    test('Less than the minimum amount of credits cannot be bought', async () => {
        const buyer = await createBuyer();
        await expect(
            createProForma(buyer, buildCheckout(buyer.organization, { credits: 99.99 * EURO })),
        ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_field', field: 'credits' }));

        const proForma = await createProForma(
            buyer,
            buildCheckout(buyer.organization, { credits: 100 * EURO }),
        );
        expect(proForma.credits).toBe(100 * EURO);
    });

    describe('Permissions', () => {
        test('Requires the feature flag', async () => {
            const buyer = await createBuyer({ enabled: false });
            const error = STExpect.simpleError({ code: 'unavailable' });
            await expect(
                createProForma(buyer, buildCheckout(buyer.organization, { credits: 200 * EURO })),
            ).rejects.toThrow(error);
            await expect(payViaTransfer(buyer, { credits: 200 * EURO })).rejects.toThrow(error);

            // Requested by the dashboard to find credits from before
            expect(await getCredits(buyer)).toBe(0);
            expect(await list(buyer)).toEqual([]);
        });

        test('Another organization cannot convert or cancel a pro forma invoice', async () => {
            const buyer = await createBuyer();
            const other = await createBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const error = STExpect.simpleError({ code: 'not_found' });
            await expect(convert(other, proForma.id, 'BB-1')).rejects.toThrow(error);
            await expect(cancel(other, proForma.id)).rejects.toThrow(error);
        });

        test('Requires finance permissions', async () => {
            const { organization } = await createBuyer();
            const { adminToken } = await initAdmin({
                organization,
                permissions: Permissions.create({ level: PermissionLevel.Read }),
            });
            const buyer = { organization, token: adminToken };
            const error = STExpect.simpleError({ code: 'permission_denied' });
            await expect(
                createProForma(buyer, buildCheckout(organization, { credits: 200 * EURO })),
            ).rejects.toThrow(error);
            await expect(getCredits(buyer)).rejects.toThrow(error);
        });
    });

    describe('Using credits', () => {
        /** Dates are saved in seconds, so the next purchase would be at the same time */
        const sentEarlier = async (organization: Organization) => {
            const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
            for (const account of await CreditService.getAccounts(seller, organization)) {
                account.lastLowBalanceEmailAt &&= hourAgo;
                account.lastEmptyBalanceEmailAt &&= hourAgo;
                await account.save();
            }
        };

        const useCreditsOf = async (organization: Organization) => {
            await useCredits({ organizationId: seller.id, payingOrganizationId: organization.id });
        };

        test('Outstanding amounts are paid automatically, and invoiced once without anything to pay', async () => {
            const buyer = await createBuyer();
            const purchase = await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 60);

            await useCreditsOf(buyer.organization);

            expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                pricePaid: 60 * EURO,
                priceOpen: 0,
            });
            expect(await getCredits(buyer)).toBe(200 * EURO - 60 * EURO);

            const invoicesOf = async () =>
                await Invoice.select().where('payingOrganizationId', buyer.organization.id).fetch();
            const before = await invoicesOf();
            expect(before.map((i) => i.id)).toEqual([
                (await Payment.getByID(purchase.id, true)).invoiceId,
            ]);

            await createInvoicesFor((await Organization.getByID(seller.id, true))!, {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            const after = await invoicesOf();
            expect(after.map((invoice) => invoice.totalWithVAT).sort((a, b) => a - b)).toEqual([
                0,
                200 * EURO,
            ]);
            expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                priceInvoiced: 60 * EURO,
            });
            await createInvoicesFor((await Organization.getByID(seller.id, true))!, {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            expect(await invoicesOf()).toHaveLength(2);
        });

        test('Pays a part when there are not enough credits', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const first = await createBalance(buyer.organization, 150);
            const second = await createBalance(buyer.organization, 100);

            await useCreditsOf(buyer.organization);

            const open = await BalanceItem.getByIDs(first.id, second.id);
            expect(open.reduce((sum, i) => sum + i.priceOpen, 0)).toBe(50 * EURO);
            expect(await getCredits(buyer)).toBe(0);
        });

        test('A pro forma invoice does not postpone a payment, and is no longer listed after it', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 60);
            await createProForma(buyer, buildCheckout(buyer.organization, { balances: [item] }));
            const other = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const list = async () =>
                (
                    await request(
                        new GetProFormaInvoicesEndpoint(),
                        'GET',
                        'pro-forma-invoices',
                        buyer,
                    )
                ).map((p: { id: string }) => p.id);
            expect(await list()).toHaveLength(2);

            await useCreditsOf(buyer.organization);
            expect((await BalanceItem.getByID(item.id, true)).priceOpen).toBe(0);
            expect(await getCredits(buyer)).toBe(140 * EURO);
            expect(await list()).toEqual([other.id]);
        });

        test('Credits come back when the payment fails, and disappear when the purchase is reversed', async () => {
            const buyer = await createBuyer();
            const purchase = await buyCredits(buyer);
            await createBalance(buyer.organization, 60);
            await CreditPaymentService.payOutstanding({
                sellingOrganization: seller,
                payingOrganization: buyer.organization,
            });
            const payment = await Payment.select()
                .where('payingOrganizationId', buyer.organization.id)
                .where('method', PaymentMethod.Credits)
                .first(true);
            expect(await getCredits(buyer)).toBe(140 * EURO);

            await setStatus(payment.id, PaymentStatus.Failed);
            expect(await getCredits(buyer)).toBe(200 * EURO);

            // The transfer was marked as paid by mistake
            await setStatus(purchase.id, PaymentStatus.Pending);
            expect(await getCredits(buyer)).toBe(0);

            const account = (await CreditService.getAccounts(seller, buyer.organization))[0];
            const mutations = await CreditMutation.select().where('accountId', account.id).fetch();
            expect(mutations.map((m) => m.amount).sort((a, b) => a - b)).toEqual([
                -200 * EURO,
                -60 * EURO,
                60 * EURO,
                200 * EURO,
            ]);
        });

        test('The same credits cannot be used twice at the same time', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const items = [
                await createBalance(buyer.organization, 150),
                await createBalance(buyer.organization, 150),
            ];
            const results = await Promise.allSettled(
                items.map((item) =>
                    CreditPaymentService.pay({
                        balanceItems: new Map([[item, item.priceOpen]]),
                        sellingOrganization: seller,
                        payingOrganization: buyer.organization,
                        customer: PaymentCustomer.create({}),
                    }),
                ),
            );
            expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
            expect(await getCredits(buyer)).toBe(50 * EURO);
        });

        test('The same amount cannot be paid twice at the same time', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 50);
            // Both requests loaded the amount before the other one paid it
            const loaded = [
                await BalanceItem.getByID(item.id, true),
                await BalanceItem.getByID(item.id, true),
            ];
            const results = await Promise.allSettled(
                loaded.map((balanceItem) =>
                    CreditPaymentService.pay({
                        balanceItems: new Map([[balanceItem, balanceItem.priceOpen]]),
                        sellingOrganization: seller,
                        payingOrganization: buyer.organization,
                        customer: PaymentCustomer.create({}),
                    }),
                ),
            );
            expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
            expect(await getCredits(buyer)).toBe(150 * EURO);
            expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                pricePaid: 50 * EURO,
                priceOpen: 0,
            });
        });

        test('An amount on two pro forma invoices is only invoiced once', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 50);
            const checkout = () => buildCheckout(buyer.organization, { balances: [item] });
            const proFormas = [
                await createProForma(buyer, checkout()),
                await createProForma(buyer, checkout()),
            ];
            const results = await Promise.allSettled(
                proFormas.map((p) => convert(buyer, p.id, 'BB-1')),
            );
            expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
            expect(
                await Payment.select().where('payingOrganizationId', buyer.organization.id).fetch(),
            ).toHaveLength(1);
        });

        test('Returns the credits when an amount is canceled or lowered afterwards', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const canceled = await createBalance(buyer.organization, 50);
            const lowered = await createBalance(buyer.organization, 40);
            await useCreditsOf(buyer.organization);
            expect(await getCredits(buyer)).toBe(200 * EURO - 90 * EURO);

            const items = await BalanceItem.getByIDs(canceled.id, lowered.id);
            for (const item of items) {
                if (item.id === canceled.id) {
                    item.status = BalanceItemStatus.Canceled;
                } else {
                    item.unitPrice = 30 * EURO;
                }
                await item.save();
            }
            await BalanceItemService.updatePaidAndPending(items);

            // Not a discount on the next invoice: that one would be refused
            const next = await createBalance(buyer.organization, 100);
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { balances: [next] }),
            );
            expect(proForma.invoice.totalWithVAT).toBe(100 * EURO);
            expect(await getCredits(buyer)).toBe(200 * EURO - 30 * EURO);

            const { invoice } = await convert(buyer, proForma.id, 'BB-1');
            expect(invoice.totalWithVAT).toBe(100 * EURO);

            // Only once
            await useCreditsOf(buyer.organization);
            expect(await getCredits(buyer)).toBe(200 * EURO - 30 * EURO);
            for (const item of await BalanceItem.getByIDs(canceled.id, lowered.id)) {
                expect(item.priceOpen).toBe(0);
            }
        });

        test('Uses the credits when activating the purchase fails', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            await createBalance(buyer.organization, 50);
            const spy = vi
                .spyOn(BalanceItemService, 'markPaid')
                .mockRejectedValueOnce(new Error('Side effect failed'));
            await expect(
                CreditPaymentService.payOutstanding({
                    sellingOrganization: seller,
                    payingOrganization: buyer.organization,
                }),
            ).rejects.toThrow('Side effect failed');
            spy.mockRestore();
            expect(await getCredits(buyer)).toBe(150 * EURO);
        });

        test('Cannot pay more than the available credits in a checkout', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 201);
            const checkout = (proForma: boolean) =>
                request(
                    new OrganizationCheckoutEndpoint(),
                    'POST',
                    'checkout',
                    buyer,
                    buildCheckout(buyer.organization, {
                        balances: [item],
                        paymentMethod: PaymentMethod.Credits,
                        proForma,
                    }),
                );
            expect(await checkout(true)).toMatchObject({
                creditsBalance: 200 * EURO,
                // The other € 1 can be paid online
                usableCreditsPrice: 200 * EURO,
            });
            await expect(checkout(false)).rejects.toThrow(
                STExpect.simpleError({ code: 'insufficient_credits' }),
            );
            expect(await getCredits(buyer)).toBe(200 * EURO);
        });

        test('Credits can be bought via transfer without a pro forma invoice', async () => {
            const buyer = await createBuyer();
            const { payment } = await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    credits: 250 * EURO,
                    paymentMethod: PaymentMethod.Transfer,
                }),
            );
            expect(payment.price).toBe(250 * EURO);
            expect(await getCredits(buyer)).toBe(0);
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect(await getCredits(buyer)).toBe(250 * EURO);
        });

        test('Activates a package with credits, without a saved payment method', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);

            const proForma = await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    bundles: [STPackageBundle.Members],
                    paymentMethod: PaymentMethod.Credits,
                    proForma: true,
                }),
            );
            expect(proForma.usableCreditsPrice).toBe(proForma.payment.price);

            const { payment } = await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    bundles: [STPackageBundle.Members],
                    paymentMethod: PaymentMethod.Credits,
                }),
            );
            expect(payment).toMatchObject({
                method: PaymentMethod.Credits,
                status: PaymentStatus.Succeeded,
                price: proForma.payment.price,
            });
            expect(await getCredits(buyer)).toBe(200 * EURO - payment.price);
            const updated = await Organization.getByID(buyer.organization.id, true);
            expect(updated.meta.packages.useMembers).toBe(true);
        });

        test('Activates the free webshops package with credits, without a saved payment method', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const { payment } = await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    bundles: [STPackageBundle.Webshops],
                    paymentMethod: PaymentMethod.Credits,
                }),
            );
            expect(payment.price).toBe(0);
            expect(await getCredits(buyer)).toBe(200 * EURO);
            const updated = await Organization.getByID(buyer.organization.id, true);
            expect(updated.meta.packages.useWebshops).toBe(true);
        });

        test('Needs at least 50 euro of credits to activate a package without a saved payment method', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const activate = async (proForma: boolean) =>
                await request(
                    new OrganizationCheckoutEndpoint(),
                    'POST',
                    'checkout',
                    buyer,
                    buildCheckout(buyer.organization, {
                        bundles: [STPackageBundle.Webshops],
                        paymentMethod: PaymentMethod.Credits,
                        proForma,
                    }),
                );
            const isActive = async () =>
                (await Organization.getByID(buyer.organization.id, true)).meta.packages.useWebshops;

            await createBalance(buyer.organization, 150);
            await useCreditsOf(buyer.organization);
            expect(await activate(true)).toMatchObject({
                creditsBalance: 50 * EURO,
                canPayAllWithCredits: true,
            });

            await createBalance(buyer.organization, 1);
            await useCreditsOf(buyer.organization);
            expect(await activate(true)).toMatchObject({
                creditsBalance: 49 * EURO,
                canPayAllWithCredits: false,
            });
            await expect(activate(false)).rejects.toThrow(
                STExpect.simpleError({ code: 'insufficient_credits' }),
            );
            expect(await isActive()).toBe(false);

            // A saved payment method can pay the future fees when the credits are used up
            const customerId = 'cst_' + buyer.organization.id.substring(0, 8);
            const { id } = mollieMocker.addMandate({ customerId });
            buyer.organization = await Organization.getByID(buyer.organization.id, true);
            buyer.organization.serverMeta.mollieCustomerId = customerId;
            buyer.organization.serverMeta.mollieMandateId = id;
            await buyer.organization.save();
            await withMandates(async () => {
                const mandate = mollieMocker.mandates.find((m) => m.id === id)!;
                mandate.status = 'invalid';
                expect((await activate(true)).canPayAllWithCredits).toBe(false);
                mandate.status = 'valid';
                expect((await activate(true)).canPayAllWithCredits).toBe(true);
                await activate(false);
            });
            expect(await isActive()).toBe(true);
            expect(await getCredits(buyer)).toBe(49 * EURO);
        });

        test('Credits cannot be bought with credits', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            await expect(
                request(
                    new OrganizationCheckoutEndpoint(),
                    'POST',
                    'checkout',
                    buyer,
                    buildCheckout(buyer.organization, {
                        credits: 200 * EURO,
                        paymentMethod: PaymentMethod.Credits,
                    }),
                ),
            ).rejects.toThrow(STExpect.simpleError({ code: 'invalid_payment_method' }));
        });

        test('New credits pay the outstanding amounts right away', async () => {
            const buyer = await createBuyer();
            const item = await createBalance(buyer.organization, 60);
            await buyCredits(buyer);
            expect((await BalanceItem.getByID(item.id, true)).priceOpen).toBe(0);
            expect(await getCredits(buyer)).toBe(140 * EURO);
        });

        test('Tells once when all credits are used, and again after they were bought again', async () => {
            await new EmailTemplateFactory({
                type: EmailTemplateType.CreditsEmpty,
                html: '<p>Empty {{payingOrganizationName}}! {{paymentUrl}}</p>',
            }).create();
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const countEmails = async () =>
                (await EmailMocker.transactional.getSucceededEmails()).filter((e) =>
                    e.html?.includes(`Empty ${buyer.organization.name}!`),
                ).length;

            await createBalance(buyer.organization, 250);
            await useCreditsOf(buyer.organization);
            await useCreditsOf(buyer.organization);
            expect(await getCredits(buyer)).toBe(0);
            expect(await countEmails()).toBe(1);

            await sentEarlier(buyer.organization);
            // Pays the remaining € 50
            await buyCredits(buyer);
            expect(await getCredits(buyer)).toBe(150 * EURO);
            await createBalance(buyer.organization, 150);
            await useCreditsOf(buyer.organization);
            expect(await countEmails()).toBe(2);
        });

        test('Emails when the transfer for credits is received, with what is left after paying outstanding amounts', async () => {
            await new EmailTemplateFactory({
                type: EmailTemplateType.CreditsAvailable,
                html: '<p>Available {{payingOrganizationName}}! {{credits}}</p>',
            }).create();
            const buyer = await createBuyer();
            await createBalance(buyer.organization, 50);
            const getEmails = async () =>
                (await EmailMocker.transactional.getSucceededEmails()).filter((e) =>
                    e.html?.includes(`Available ${buyer.organization.name}!`),
                );

            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const { payment } = await convert(buyer, proForma.id, 'BB-1');
            await QueueHandler.awaitAll();
            expect(await getEmails()).toHaveLength(0);

            await setStatus(payment!.id, PaymentStatus.Succeeded);
            await QueueHandler.awaitAll();
            const emails = await getEmails();
            expect(emails).toHaveLength(1);
            expect(emails[0].html).toContain(Formatter.price(150 * EURO));
        });

        test('Warns once per purchase when the credits are almost used up', async () => {
            await new EmailTemplateFactory({
                type: EmailTemplateType.CreditsLow,
                html: '<p>{{payingOrganizationName}}: {{credits}}, {{paymentUrl}}</p>',
            }).create();
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const getWarnings = async () =>
                (await EmailMocker.transactional.getSucceededEmails())
                    .map((e) => e.html ?? '')
                    .filter((html) => html.includes(buyer.organization.name + ': '));

            await createBalance(buyer.organization, 150);
            await useCreditsOf(buyer.organization);
            expect(await getWarnings()).toHaveLength(0);

            await createBalance(buyer.organization, 20);
            await useCreditsOf(buyer.organization);
            const warnings = await getWarnings();
            expect(warnings).toHaveLength(1);
            expect(warnings[0]).toContain(
                `${Formatter.price(30 * EURO)}, https://${buyer.organization.getDashboardHost()}/boekhouding/openstaand/${seller.uri}/credits`,
            );

            await useCreditsOf(buyer.organization);
            expect(await getWarnings()).toHaveLength(1);

            await sentEarlier(buyer.organization);
            await buyCredits(buyer);
            await useCreditsOf(buyer.organization);
            expect(await getWarnings()).toHaveLength(1);
            await createBalance(buyer.organization, 200);
            await useCreditsOf(buyer.organization);
            expect(await getWarnings()).toHaveLength(2);
        });
    });

    describe('Paying a part with credits', () => {
        /** € 200 credits and an outstanding amount of € 250 */
        const createPartialBuyer = async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            const item = await createBalance(buyer.organization, 250);
            return { buyer, item };
        };

        const checkoutPart = async (
            { buyer, item }: Awaited<ReturnType<typeof createPartialBuyer>>,
            paymentMethod: PaymentMethod,
            creditsPrice = 200 * EURO,
        ) =>
            await request(
                new OrganizationCheckoutEndpoint(),
                'POST',
                'checkout',
                buyer,
                buildCheckout(buyer.organization, {
                    balances: [item],
                    paymentMethod,
                    creditsPrice,
                }),
            );

        const getCreditsPayment = async ({ organization }: { organization: Organization }) =>
            (await Payment.select()
                .where('payingOrganizationId', organization.id)
                .where('method', PaymentMethod.Credits)
                .first(false))!;

        test('Uses the credits when the other part is paid, and only invoices that part', async () => {
            const data = await createPartialBuyer();
            const { buyer, item } = data;
            const invoicesBefore = await getInvoices(buyer);

            const { payment } = await checkoutPart(data, PaymentMethod.Bancontact);
            expect(payment.price).toBe(50 * EURO);
            // Reserved, so nothing else can use them in the meantime
            expect(await getCredits(buyer)).toBe(0);
            expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                pricePaid: 0,
                pricePending: 250 * EURO,
                priceOpen: 0,
            });

            await mollieMocker.succeedPayment();
            expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                pricePaid: 250 * EURO,
                pricePending: 0,
                priceOpen: 0,
            });
            expect(await getCreditsPayment(buyer)).toMatchObject({
                status: PaymentStatus.Succeeded,
                price: 200 * EURO,
            });
            expect(await getCredits(buyer)).toBe(0);

            await createInvoicesFor((await Organization.getByID(seller.id, true))!, {
                now: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
            });
            const ids = invoicesBefore.map((i) => i.id);
            const invoices = (await getInvoices(buyer)).filter((i) => !ids.includes(i.id));
            expect(invoices.map((i) => i.totalWithVAT)).toEqual([50 * EURO]);
        });

        test('Returns the credits when the other part is not paid', async () => {
            const data = await createPartialBuyer();
            await checkoutPart(data, PaymentMethod.Bancontact);
            await mollieMocker.failPayment();
            expect(await getCredits(data.buyer)).toBe(200 * EURO);
            expect((await BalanceItem.getByID(data.item.id, true)).priceOpen).toBe(250 * EURO);
        });

        test('Returns the credits when the other payment cannot be started', async () => {
            const data = await createPartialBuyer();
            await expect(checkoutPart(data, PaymentMethod.CreditCard)).rejects.toThrow();
            expect(await getCredits(data.buyer)).toBe(200 * EURO);
            expect((await BalanceItem.getByID(data.item.id, true)).priceOpen).toBe(250 * EURO);
        });

        test('Cannot use more than the available credits or leave a few cents', async () => {
            const data = await createPartialBuyer();
            for (const creditsPrice of [201 * EURO, 250 * EURO]) {
                await expect(
                    checkoutPart(data, PaymentMethod.Bancontact, creditsPrice),
                ).rejects.toThrow(STExpect.simpleError({ code: 'insufficient_credits' }));
            }
            await expect(checkoutPart(data, PaymentMethod.Bancontact, -EURO)).rejects.toThrow(
                STExpect.simpleError({ code: 'invalid_field' }),
            );
            const small = await createBalance(data.buyer.organization, 200.5);
            await expect(
                checkoutPart(
                    { buyer: data.buyer, item: small },
                    PaymentMethod.Bancontact,
                    200 * EURO,
                ),
            ).rejects.toThrow(STExpect.simpleError({ code: 'insufficient_credits' }));
            expect(await getCredits(data.buyer)).toBe(200 * EURO);
        });

        test('Cannot use the same credits in two checkouts', async () => {
            const data = await createPartialBuyer();
            const second = await createBalance(data.buyer.organization, 250);
            const results = await Promise.allSettled([
                checkoutPart(data, PaymentMethod.Bancontact),
                checkoutPart({ buyer: data.buyer, item: second }, PaymentMethod.Bancontact),
            ]);
            expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
            expect(await getCredits(data.buyer)).toBe(0);
        });

        test('Keeps the credits reserved when the transfer is replaced by an online payment', async () => {
            const data = await createPartialBuyer();
            const { buyer, item } = data;
            const { proFormaInvoice } = await checkoutPart(data, PaymentMethod.Transfer);
            expect(proFormaInvoice.invoice.totalWithVAT).toBe(50 * EURO);

            await pay(buyer, proFormaInvoice.id, PaymentMethod.Bancontact);
            expect(await getCredits(buyer)).toBe(0);
            await mollieMocker.failPayment();
            expect(await getCredits(buyer)).toBe(0);

            await pay(buyer, proFormaInvoice.id, PaymentMethod.Bancontact);
            await mollieMocker.succeedPayment();
            expect(await BalanceItem.getByID(item.id, true)).toMatchObject({
                pricePaid: 250 * EURO,
                priceOpen: 0,
            });
            expect((await getCreditsPayment(buyer)).status).toBe(PaymentStatus.Succeeded);
        });

        test('Returns the credits when the pro forma invoice of the transfer is canceled', async () => {
            const data = await createPartialBuyer();
            const { proFormaInvoice } = await checkoutPart(data, PaymentMethod.Transfer);
            await cancel(data.buyer, proFormaInvoice.id);
            expect(await getCredits(data.buyer)).toBe(200 * EURO);
        });

        test('Uses the reserved credits when a saved card is charged immediately', async () => {
            const data = await createPartialBuyer();
            const { proFormaInvoice } = await checkoutPart(data, PaymentMethod.Transfer);
            const createPayment = PaymentService.createPayment.bind(PaymentService);
            const spy = vi
                .spyOn(PaymentService, 'createPayment')
                .mockImplementationOnce(async (options) => {
                    const result = (await createPayment(options))!;
                    await setStatus(result.payment.id, PaymentStatus.Succeeded);
                    await result.payment.refresh();
                    return result;
                });
            await pay(data.buyer, proFormaInvoice.id, PaymentMethod.Bancontact);
            spy.mockRestore();
            expect((await getCreditsPayment(data.buyer)).status).toBe(PaymentStatus.Succeeded);
        });

        test('Repairs a reservation that was interrupted', async () => {
            const data = await createPartialBuyer();
            await checkoutPart(data, PaymentMethod.Bancontact);
            const reserved = await getCreditsPayment(data.buyer);
            await SQL.update(CreditMutation.table)
                .set('dependingOnPaymentId', null)
                .where('paymentId', reserved.id)
                .update();

            // Never while the checkout can still be busy
            await useCredits((await CreditService.getAccounts(seller, data.buyer.organization))[0]);
            expect(await getCredits(data.buyer)).toBe(0);

            reserved.createdAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
            await reserved.save();
            await CreditPaymentService.repair(seller, data.buyer.organization);
            expect(await getCredits(data.buyer)).toBe(200 * EURO);
        });

        test('Keeps the credits when requesting the pro forma invoice fails', async () => {
            const { buyer, item } = await createPartialBuyer();
            const spy = vi
                .spyOn(InvoicePdfService, 'generateProFormaPdf')
                .mockRejectedValueOnce(new Error('Renderer unavailable'));
            await expect(
                createProForma(
                    buyer,
                    buildCheckout(buyer.organization, {
                        balances: [item],
                        creditsPrice: 200 * EURO,
                    }),
                ),
            ).rejects.toThrow('Renderer unavailable');
            spy.mockRestore();
            expect(await getCredits(buyer)).toBe(200 * EURO);
        });

        test('Requests a pro forma invoice for the part that the credits do not cover', async () => {
            const { buyer, item } = await createPartialBuyer();
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { balances: [item], creditsPrice: 200 * EURO }),
            );
            expect(proForma.invoice.totalWithVAT).toBe(50 * EURO);
            expect(await getCredits(buyer)).toBe(0);
            expect((await BalanceItem.getByID(item.id, true)).priceOpen).toBe(50 * EURO);
            expect(await list(buyer)).toEqual([proForma.id]);

            const { payment, invoice } = await convert(buyer, proForma.id, 'BB-9');
            expect(invoice).toMatchObject({ reference: 'BB-9', totalWithVAT: 50 * EURO });
            await setStatus(payment.id, PaymentStatus.Succeeded);
            expect((await BalanceItem.getByID(item.id, true)).pricePaid).toBe(250 * EURO);
        });

        test('Only activates a package after the other part is paid', async () => {
            const buyer = await createBuyer();
            await buyCredits(buyer);
            await createBalance(buyer.organization, 190);
            await useCredits((await CreditService.getAccounts(seller, buyer.organization))[0]);
            expect(await getCredits(buyer)).toBe(10 * EURO);

            // € 1 per member
            const group = await new GroupFactory({ organization: buyer.organization }).create();
            for (let i = 0; i < 30; i++) {
                const member = await new MemberFactory({
                    organization: buyer.organization,
                }).create();
                await new RegistrationFactory({ member, group }).create();
            }

            const checkout = buildCheckout(buyer.organization, {
                bundles: [STPackageBundle.Members],
                paymentMethod: PaymentMethod.Bancontact,
                creditsPrice: 10 * EURO,
            });
            checkout.createMandate = CreateMandateSettings.create({ saveAsDefault: true });
            const isActive = async () =>
                (await Organization.getByID(buyer.organization.id, true)).meta.packages.useMembers;
            await withMandates(async () => {
                const { payment } = await request(
                    new OrganizationCheckoutEndpoint(),
                    'POST',
                    'checkout',
                    buyer,
                    checkout,
                );
                expect(payment.price).toBeGreaterThan(0);
            });
            expect(await isActive()).toBe(false);
            expect(await getCredits(buyer)).toBe(0);

            await mollieMocker.succeedPayment();
            expect(await isActive()).toBe(true);
            expect(await getCredits(buyer)).toBe(0);
            const open = await BalanceItem.select()
                .where('payingOrganizationId', buyer.organization.id)
                .where('priceOpen', '!=', 0)
                .fetch();
            expect(open).toHaveLength(0);
        });
    });

    test('Pays a pro forma invoice with a saved bank account or card', async () => {
        const buyer = await createBuyer();
        const customerId = 'cst_' + buyer.organization.id.substring(0, 8);
        const { id } = mollieMocker.addMandate({ customerId });
        buyer.organization.serverMeta.mollieCustomerId = customerId;
        await buyer.organization.save();
        await withMandates(async () => {
            const mandates = await request(
                new GetOrganizationMandatesEndpoint(),
                'GET',
                'mandates',
                buyer,
            );
            const mandate = mandates.find((m: { id: string }) => m.id === id);
            const proForma = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            const { payment } = await request(
                new PayProFormaInvoiceEndpoint(),
                'POST',
                `pro-forma-invoices/${proForma.id}/payment`,
                buyer,
                PayProFormaInvoiceRequest.create({
                    purchaseOrderNumber: 'BB-1',
                    paymentMethod: PaymentMethod.Unknown,
                    mandate,
                }),
            );
            expect((await Payment.getByID(payment.id, true)).mandateId).toBe(id);
            await mollieMocker.succeedPayment();
            expect((await getInvoices(buyer)).map((i) => i.reference)).toEqual(['BB-1']);
            expect(await getCredits(buyer)).toBe(200 * EURO);
        });
    });

    test('Only mentions a school on the pro forma invoice of a school', async () => {
        const buyer = await createBuyer();
        const getHtml = async () => {
            const { id } = await createProForma(
                buyer,
                buildCheckout(buyer.organization, { credits: 200 * EURO }),
            );
            return (await InvoicePdfService.generateProFormaHtml(
                await ProFormaInvoice.getByID(id, true),
            ))!;
        };
        buyer.organization.meta.type = OrganizationType.School;
        await buyer.organization.save();
        expect(await getHtml()).toContain('in je school.');
        buyer.organization.meta.type = OrganizationType.Youth;
        await buyer.organization.save();
        expect(await getHtml()).toContain('in je organisatie.');
    });
});
