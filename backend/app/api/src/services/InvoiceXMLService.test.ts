import {
    BalanceItemFactory,
    Invoice,
    InvoicedBalanceItem,
    Organization,
    OrganizationFactory,
    Payment,
} from '@stamhoofd/models';
import {
    Address,
    Company,
    File,
    PaymentCustomer,
    PaymentMethod,
    PaymentMethodHelper,
    PaymentStatus,
    PaymentType,
    PeppolEndointId,
    TransferSettings,
    VATSubtotal,
} from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { Country } from '@stamhoofd/types/Country';
import { v4 as uuidv4 } from 'uuid';
import { vi } from 'vitest';
import { InvoicePdfService } from './InvoicePdfService.js';
import { InvoiceXMlService } from './InvoiceXMLService.js';

describe('InvoiceXMlService', () => {
    beforeEach(() => {
        // The pdf is embedded as base64 in the UBL; avoid the real network download.
        vi.spyOn(InvoicePdfService, 'downloadPdf').mockResolvedValue(Buffer.from('%PDF-1.4 test'));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const belgianAddress = () =>
        Address.create({
            street: 'Teststraat',
            number: '1',
            city: 'Gent',
            postalCode: '9000',
            country: Country.Belgium,
        });

    const seller = () =>
        Company.create({
            name: 'Seller',
            legalForm: CompanyLegalForm.PrivateLimitedCompany,
            VATNumber: 'BE0411905847',
            companyNumber: '0411905847',
            address: belgianAddress(),
            administrationEmail: 'billing@seller.be',
        });

    /**
     * Builds and persists a minimal, valid invoice for the given customer company, with one
     * invoiced line, so that InvoiceXMlService.buildXml can generate the UBL.
     */
    const buildInvoiceFor = async (
        company: Company,
        options?: { comments?: string | null; isReceipt?: boolean },
    ) => {
        const organization = await new OrganizationFactory({}).create();

        const invoice = new Invoice();
        invoice.organizationId = organization.id;
        invoice.number = 'F2026-001';
        invoice.invoicedAt = new Date(2026, 0, 15);
        invoice.pdf = new File({
            id: uuidv4(),
            server: 'https://files.example.com',
            path: 'test.pdf',
            size: 100,
            name: 'invoice',
            contentType: 'application/pdf',
        });
        invoice.customer = PaymentCustomer.create({ company });
        invoice.seller = seller();
        invoice.comments = options?.comments ?? null;
        invoice.isReceipt = options?.isReceipt ?? false;
        invoice.totalWithVAT = 12_10;
        invoice.totalWithoutVAT = 10_00;
        invoice.VATTotalAmount = 2_10;
        invoice.payableRoundingAmount = 0;
        invoice.VATTotal = [
            VATSubtotal.create({ VATPercentage: 21, taxablePrice: 10_00, VAT: 2_10 }),
        ];
        await invoice.save();

        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            amount: 1,
            unitPrice: 10_00,
        }).create();

        const item = new InvoicedBalanceItem();
        item.organizationId = organization.id;
        item.invoiceId = invoice.id;
        item.balanceItemId = balanceItem.id;
        item.name = 'Test item';
        item.unitPrice = 10_00;
        item.totalWithoutVAT = 10_00;
        item.quantity = 1_00_00;
        item.VATPercentage = 21;
        item.balanceInvoicedAmount = 12_10;
        await item.save();

        return invoice;
    };

    describe('Payment information', () => {
        const buildPaidInvoice = async (
            payments: {
                method: PaymentMethod;
                status: PaymentStatus;
                euro: number;
                transferSettings?: TransferSettings;
                transferDescription?: string;
                type?: PaymentType;
            }[],
        ) => {
            const invoice = await buildInvoiceFor(
                Company.create({
                    name: 'Customer BV',
                    VATNumber: 'BE0123456749',
                    companyNumber: '0123456749',
                    address: belgianAddress(),
                }),
            );
            invoice.totalWithoutVAT = 100_0000;
            invoice.VATTotalAmount = 21_0000;
            invoice.totalWithVAT = 121_0000;
            await invoice.save();

            for (const [
                index,
                { method, status, euro, transferSettings, transferDescription, type },
            ] of payments.entries()) {
                const payment = new Payment();
                payment.organizationId = invoice.organizationId;
                payment.invoiceId = invoice.id;
                payment.method = method;
                payment.status = status;
                payment.type = type ?? PaymentType.Payment;
                payment.price = euro * 1_0000;
                payment.transferSettings = transferSettings ?? null;
                payment.transferDescription =
                    transferDescription === undefined
                        ? 'Payment ' + (index + 1)
                        : transferDescription;
                payment.createdAt = new Date(2026, 0, 1 + index);
                await payment.save();
            }
            return invoice;
        };

        const getAmounts = (xml: string) =>
            ['PrepaidAmount', 'PayableAmount'].map((tag) =>
                Number(xml.match(new RegExp(`<cbc:${tag}[^>]*>([^<]*)<`))![1]),
            );

        const transfer = {
            method: PaymentMethod.Transfer,
            status: PaymentStatus.Pending,
            euro: 121,
        };
        const paidOnline = {
            method: PaymentMethod.Bancontact,
            status: PaymentStatus.Succeeded,
            euro: 121,
        };

        test('a transfer goes to the account of the payment', async () => {
            const invoice = await buildPaidInvoice([
                {
                    ...transfer,
                    transferSettings: TransferSettings.create({
                        iban: 'BE56 5871 2795 2688',
                        creditor: 'Chess club & co',
                    }),
                },
            ]);
            const xml = await InvoiceXMlService.buildXml(invoice);
            expect(xml).toContain('<cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>');
            expect(xml).toContain('<cbc:PaymentID>Payment 1</cbc:PaymentID>');
            expect(xml).toContain('<cbc:ID>BE56587127952688</cbc:ID>');
            expect(xml).toContain('<cbc:Name>Chess club &amp; co</cbc:Name>');
            expect(getAmounts(xml)).toEqual([0, 121]);
        });

        test('a transfer without its own account goes to the account of the organization', async () => {
            const invoice = await buildPaidInvoice([transfer]);
            const organization = await Organization.getByID(invoice.organizationId, true);
            organization.meta.transferSettings.iban = 'BE68539007547034';
            await organization.save();
            const xml = await InvoiceXMlService.buildXml(invoice);
            expect(xml).toContain('<cbc:ID>BE68539007547034</cbc:ID>');
            expect(xml).toContain(`<cbc:Name>${organization.name}</cbc:Name>`);
        });

        // PEPPOL refuses a transfer without an account (BR-61)
        test('a transfer without an account has no payment instructions', async () => {
            const invoice = await buildPaidInvoice([transfer]);
            const xml = await InvoiceXMlService.buildXml(invoice);
            expect(xml).not.toContain('<cac:PaymentMeans>');
            expect(getAmounts(xml)).toEqual([0, 121]);
        });

        test('only the payments that succeeded are prepaid', async () => {
            const parts = [
                { ...paidOnline, euro: 21 },
                {
                    ...transfer,
                    euro: 100,
                    transferSettings: TransferSettings.create({ iban: 'BE56587127952688' }),
                },
            ];
            for (const payments of [parts, parts.toReversed()]) {
                const xml = await InvoiceXMlService.buildXml(await buildPaidInvoice(payments));
                expect(getAmounts(xml)).toEqual([21, 100]);
                // How to pay the rest
                expect(xml).toContain('<cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>');
                expect(xml).toContain('<cbc:ID>BE56587127952688</cbc:ID>');
            }
        });

        test('the PDF in the XML has the same account, and is not paid when a part is still open', async () => {
            const invoice = await buildPaidInvoice([
                { ...paidOnline, euro: 21 },
                {
                    ...transfer,
                    euro: 100,
                    transferSettings: TransferSettings.create({ iban: 'BE56587127952688' }),
                },
            ]);
            const organization = await Organization.getByID(invoice.organizationId, true);
            organization.meta.transferSettings.iban = 'BE68539007547034';
            await organization.save();

            const html = await InvoicePdfService.generateHtml(invoice);
            expect(html).toContain('BE56587127952688');
            expect(html).toContain('Payment 2');
            expect(html).not.toContain('BE68539007547034');
        });

        const getMessages = async (payments: Parameters<typeof buildPaidInvoice>[0]) => {
            const html = (await InvoicePdfService.generateHtml(await buildPaidInvoice(payments)))!;
            const messages = html.slice(html.indexOf('<div class="messages">'));
            return [...messages.matchAll(/<span class="text"\s*>([\s\S]*?)<\/span\s*>/g)]
                .map((m) =>
                    m[1]
                        .replace(/<br\s*\/>/g, ' | ')
                        .replace(/\s+/g, ' ')
                        .trim(),
                )
                .slice(1); // Archive notice
        };
        const transferSettings = TransferSettings.create({ iban: 'BE56587127952688' });

        test('the PDF lists what is paid, and how to pay the rest', async () => {
            expect(
                await getMessages([
                    { ...transfer, euro: 100, transferSettings },
                    { ...paidOnline, euro: 21 },
                ]),
            ).toEqual([
                `€ 21 al betaald via ${PaymentMethodHelper.getName(PaymentMethod.Bancontact)}`,
                [
                    '€ 100 nog te betalen via overschrijving',
                    'Op rekeningnummer BE56587127952688',
                    'Met mededeling Payment 1',
                ].join(' | '),
            ]);
        });

        test('credits are lines on the invoice, so they are not an amount that is already paid', async () => {
            const credits = {
                method: PaymentMethod.Credits,
                status: PaymentStatus.Succeeded,
                euro: 80,
            };
            const openTransfer = { ...transfer, euro: 121, transferSettings };

            const [message, ...others] = await getMessages([credits, openTransfer]);
            expect(others).toHaveLength(0);
            expect(message).toContain('BE56587127952688');
            expect(message).not.toContain('€');

            const xml = await InvoiceXMlService.buildXml(
                await buildPaidInvoice([credits, openTransfer]),
            );
            expect(getAmounts(xml)).toEqual([0, 121]);
            expect(xml).toContain('<cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>');

            const paidXml = await InvoiceXMlService.buildXml(
                await buildPaidInvoice([credits, paidOnline]),
            );
            expect(getAmounts(paidXml)).toEqual([121, 0]);
        });

        test('the PDF adds up what is paid per payment method, but keeps every open transfer', async () => {
            const messages = await getMessages([
                { ...paidOnline, euro: 20 },
                { ...paidOnline, euro: 30 },
                { ...paidOnline, euro: -4 },
                { method: PaymentMethod.PointOfSale, status: PaymentStatus.Pending, euro: 5 },
                { ...transfer, euro: 60, transferSettings },
                { ...transfer, euro: 10, transferSettings },
            ]);
            expect(messages.map((m) => m.split(' via ')[0])).toEqual([
                '€ 50 al betaald',
                '€ 4 terugbetaald',
                `€ 5 nog te betalen ${PaymentMethodHelper.getName(PaymentMethod.PointOfSale)}`,
                '€ 60 nog te betalen',
                '€ 10 nog te betalen',
            ]);
            expect(messages[3]).toContain('Payment 5');
            expect(messages[4]).toContain('Payment 6');
        });

        test('the PDF tells how every other payment is handled', async () => {
            const { Refund, Chargeback } = PaymentType;
            const { DirectDebit, Unknown } = PaymentMethod;
            const [method, directDebit] = [PaymentMethod.Bancontact, DirectDebit].map((m) =>
                PaymentMethodHelper.getName(m),
            );
            expect(
                await getMessages([
                    { ...paidOnline, euro: 100 },
                    { method: DirectDebit, status: PaymentStatus.Succeeded, euro: 40 },
                    {
                        method: DirectDebit,
                        status: PaymentStatus.Succeeded,
                        euro: -10,
                        type: Refund,
                    },
                    {
                        method: DirectDebit,
                        status: PaymentStatus.Succeeded,
                        euro: -20,
                        type: Chargeback,
                    },
                    { method: DirectDebit, status: PaymentStatus.Pending, euro: 9 },
                    { ...paidOnline, status: PaymentStatus.Pending, euro: -3, type: Refund },
                    { method: Unknown, status: PaymentStatus.Pending, euro: 5 },
                ]),
            ).toEqual([
                `€ 100 al betaald via ${method}`,
                `€ 40 al betaald via ${directDebit}`,
                `€ 10 terugbetaald via ${directDebit}`,
                `€ 20 teruggevorderd via ${directDebit}`,
                `€ 9 wordt automatisch betaald via ${directDebit}`,
                `€ 3 nog terug te betalen via ${method}`,
                '€ 5 nog te betalen',
            ]);
        });

        test('the reference of a transfer is not changed in the PDF', async () => {
            const [, message] = await getMessages([
                { ...paidOnline, euro: 21 },
                {
                    ...transfer,
                    euro: 100,
                    transferSettings,
                    transferDescription: 'Kamp $$ $& <2026>',
                },
            ]);
            expect(message).toContain('Kamp $$ $&amp; &lt;2026&gt;');
        });

        test('a payment of zero and a credit note do not add lines to the PDF', async () => {
            const messages = await getMessages([paidOnline, { ...transfer, euro: 0 }]);
            expect(messages).toHaveLength(1);
            expect(messages[0]).not.toContain('€');

            const invoice = await buildPaidInvoice([
                { ...paidOnline, euro: -100 },
                { ...transfer, euro: -21 },
            ]);
            invoice.totalWithVAT = -121_0000;
            await invoice.save();
            const html = await InvoicePdfService.generateHtml(invoice);
            expect(html).not.toContain('terugbetaald');
            expect(html).not.toContain('nog terug te betalen');
        });

        test('the PDF needs no amounts for deductions from the balance, also after a refund', async () => {
            const deduction = {
                method: PaymentMethod.AccountDeductions,
                status: PaymentStatus.Succeeded,
            };
            const message = 'Het bedrag werd reeds ingehouden van jouw Stripe balans.';
            expect(await getMessages([{ ...deduction, euro: 121 }])).toEqual([message]);
            expect(
                await getMessages([
                    { ...deduction, euro: 125 },
                    { ...deduction, euro: -4, type: PaymentType.Refund },
                ]),
            ).toEqual([message]);
        });

        test('the PDF needs no amounts for one payment method', async () => {
            for (const payments of [
                [paidOnline],
                [
                    { ...paidOnline, euro: 21 },
                    { ...paidOnline, euro: 100 },
                ],
                [{ ...transfer, transferSettings }],
            ]) {
                const messages = await getMessages(payments);
                expect(messages).toHaveLength(1);
                expect(messages[0]).not.toContain('€');
            }
        });

        test('a transfer is explained when another payment is older', async () => {
            const invoice = await buildPaidInvoice([
                { method: PaymentMethod.PointOfSale, status: PaymentStatus.Pending, euro: 21 },
                {
                    ...transfer,
                    euro: 100,
                    transferSettings: TransferSettings.create({ iban: 'BE56587127952688' }),
                },
            ]);
            const xml = await InvoiceXMlService.buildXml(invoice);
            expect(xml).toContain('<cbc:PaymentID>Payment 2</cbc:PaymentID>');
            expect(getAmounts(xml)).toEqual([0, 121]);
        });

        test('a refund that is not paid back yet does not ask for a transfer', async () => {
            const invoice = await buildPaidInvoice([
                {
                    ...transfer,
                    euro: -21,
                    transferSettings: TransferSettings.create({ iban: 'BE56587127952688' }),
                },
                { ...paidOnline, euro: 142 },
            ]);
            const xml = await InvoiceXMlService.buildXml(invoice);
            expect(xml).not.toContain('<cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>');
            expect(getAmounts(xml)).toEqual([142, -21]);
        });

        // PEPPOL refuses empty elements (R008)
        test('a transfer without a description has no empty reference', async () => {
            const invoice = await buildPaidInvoice([
                {
                    ...transfer,
                    transferSettings: TransferSettings.create({ iban: 'BE56587127952688' }),
                    transferDescription: '',
                },
            ]);
            const xml = await InvoiceXMlService.buildXml(invoice);
            expect(xml).toContain('<cbc:ID>BE56587127952688</cbc:ID>');
            expect(xml).not.toContain('<cbc:PaymentID>');
        });

        test('an invoice is prepaid when all payments succeeded, or without payments', async () => {
            for (const payments of [
                [],
                [paidOnline],
                [
                    { ...paidOnline, euro: 21 },
                    { ...paidOnline, euro: 100 },
                ],
            ]) {
                const xml = await InvoiceXMlService.buildXml(await buildPaidInvoice(payments));
                expect(getAmounts(xml)).toEqual([121, 0]);
            }
        });
    });

    test('generates XML for a Belgian company with a VAT number', async () => {
        const company = Company.create({
            name: 'Customer BV',
            VATNumber: 'BE0123456749',
            companyNumber: '0123456749',
            address: belgianAddress(),
        });
        const invoice = await buildInvoiceFor(company);

        const xml = await InvoiceXMlService.buildXml(invoice);
        expect(xml).not.toContain('OrderReference');

        invoice.reference = 'BB & 15';
        expect(await InvoiceXMlService.buildXml(invoice)).toContain(
            '</cbc:BuyerReference><cac:OrderReference><cbc:ID>BB &amp; 15</cbc:ID></cac:OrderReference>',
        );

        expect(xml).toContain('<cbc:Name>Customer BV</cbc:Name>');
        // The legal form is mandatory on an invoice
        expect(xml).toContain('<cbc:Name>Seller BV</cbc:Name>');
        expect(xml).toContain('<cbc:RegistrationName>Seller BV</cbc:RegistrationName>');
        // No custom PEPPOL id: the endpoint id is the derived KBO number.
        expect(xml).toContain('<cbc:EndpointID schemeID="0208">0123456749</cbc:EndpointID>');
        // The legal entity company id is the derived KBO number.
        expect(xml).toContain('<cbc:CompanyID schemeID="0208">0123456749</cbc:CompanyID>');
        // The VAT number is registered as a tax scheme.
        expect(xml).toContain('<cbc:CompanyID>BE0123456749</cbc:CompanyID>');
    });

    test('generates XML for a Belgian company with only a company number', async () => {
        const company = Company.create({
            name: 'Customer',
            legalForm: CompanyLegalForm.Association,
            VATNumber: null,
            companyNumber: '0123456749',
            address: belgianAddress(),
        });
        const invoice = await buildInvoiceFor(company);

        const xml = await InvoiceXMlService.buildXml(invoice);

        // A Belgian company has to mention its legal form
        expect(xml).toContain('<cbc:Name>Customer VZW</cbc:Name>');
        expect(xml).toContain('<cbc:RegistrationName>Customer VZW</cbc:RegistrationName>');
        expect(xml).toContain('<cbc:EndpointID schemeID="0208">0123456749</cbc:EndpointID>');
        expect(xml).toContain('<cbc:CompanyID schemeID="0208">0123456749</cbc:CompanyID>');
        // No VAT number for this company: no customer VAT tax scheme.
        expect(xml).not.toContain('BE0123456749');
    });

    test('generates XML for a Belgian company with a VAT number and a custom PEPPOL id', async () => {
        const company = Company.create({
            name: 'Customer BV',
            VATNumber: 'BE0123456749',
            companyNumber: '0123456749',
            address: belgianAddress(),
            customPeppolEndpointId: PeppolEndointId.create({
                schemeID: '0088',
                id: '5412345000013',
            }),
        });
        const invoice = await buildInvoiceFor(company);

        const xml = await InvoiceXMlService.buildXml(invoice);

        // The custom PEPPOL id is used as the delivery endpoint id.
        expect(xml).toContain('<cbc:EndpointID schemeID="0088">5412345000013</cbc:EndpointID>');
        // But the legal entity company id remains the derived KBO number.
        expect(xml).toContain('<cbc:CompanyID schemeID="0208">0123456749</cbc:CompanyID>');
        expect(xml).toContain('<cbc:CompanyID>BE0123456749</cbc:CompanyID>');
    });

    test('generates XML for a Belgian company with only a company number and a custom PEPPOL id', async () => {
        const company = Company.create({
            name: 'Customer VZW',
            VATNumber: null,
            companyNumber: '0123456749',
            address: belgianAddress(),
            customPeppolEndpointId: PeppolEndointId.create({ schemeID: '0060', id: '123456789' }),
        });
        const invoice = await buildInvoiceFor(company);

        const xml = await InvoiceXMlService.buildXml(invoice);

        expect(xml).toContain('<cbc:EndpointID schemeID="0060">123456789</cbc:EndpointID>');
        expect(xml).toContain('<cbc:CompanyID schemeID="0208">0123456749</cbc:CompanyID>');
        expect(xml).not.toContain('BE0123456749');
    });

    test('cannot generate XML for a company without a company number, even with a custom PEPPOL id', async () => {
        const company = Company.create({
            name: 'No Number',
            VATNumber: null,
            companyNumber: null,
            address: belgianAddress(),
            customPeppolEndpointId: PeppolEndointId.create({
                schemeID: '0088',
                id: '5412345000013',
            }),
        });
        const invoice = await buildInvoiceFor(company);

        // The legal entity company id (peppolCompanyId) requires a VAT or company number,
        // so a custom endpoint id alone is not enough.
        await expect(InvoiceXMlService.buildXml(invoice)).rejects.toThrow(
            'Missing customer peppol id',
        );
    });

    test('writes the comments as a note and escapes them', async () => {
        const company = Company.create({
            name: 'Customer BV',
            VATNumber: 'BE0123456749',
            companyNumber: '0123456749',
            address: belgianAddress(),
        });
        const invoice = await buildInvoiceFor(company, { comments: 'Correctie <test> & co' });

        const xml = await InvoiceXMlService.buildXml(invoice);

        expect(xml).toContain(
            '<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode><cbc:Note>Correctie &lt;test&gt; &amp; co</cbc:Note>',
        );
    });

    test('does not write a note without comments', async () => {
        const company = Company.create({
            name: 'Customer BV',
            VATNumber: 'BE0123456749',
            companyNumber: '0123456749',
            address: belgianAddress(),
        });
        const invoice = await buildInvoiceFor(company);

        const xml = await InvoiceXMlService.buildXml(invoice);
        expect(xml).not.toContain('<cbc:Note>');
    });

    test('never generates XML for a receipt', async () => {
        const company = Company.create({
            name: 'Customer BV',
            VATNumber: 'BE0123456749',
            companyNumber: '0123456749',
            address: belgianAddress(),
        });
        const invoice = await buildInvoiceFor(company, { isReceipt: true });

        await expect(InvoiceXMlService.buildXml(invoice)).rejects.toThrow(
            'Cannot generate UBL for a receipt',
        );

        await InvoiceXMlService.generateXml(invoice);
        expect(invoice.xml).toBeNull();
    });

    /** Changes the invoice to 7 x € 10 minus 3 x € 5, with 1 cent of rounding. The sign -1 credits exactly the same. */
    const setLines = async (invoice: Invoice, sign: 1 | -1) => {
        const [first] = await InvoicedBalanceItem.select().where('invoiceId', invoice.id).fetch();
        first.quantity = 7_00_00;
        // Either the unit price or the quantity can be negative
        first.unitPrice = sign * 10_0000;
        first.totalWithoutVAT = sign * 70_0000;
        await first.save();

        const second = new InvoicedBalanceItem();
        second.organizationId = first.organizationId;
        second.invoiceId = invoice.id;
        second.balanceItemId = first.balanceItemId;
        second.name = 'Returned item';
        second.quantity = sign * -3_00_00;
        second.unitPrice = 5_0000;
        second.totalWithoutVAT = sign * -15_0000;
        second.VATPercentage = 21;
        await second.save();

        invoice.totalWithoutVAT = sign * 55_0000;
        invoice.VATTotalAmount = sign * 11_5500;
        invoice.VATTotal = [
            VATSubtotal.create({
                VATPercentage: 21,
                taxablePrice: sign * 55_0000,
                VAT: sign * 11_5500,
            }),
        ];
        invoice.payableRoundingAmount = sign * 100;
        invoice.totalWithVAT = sign * 66_5600;
        await invoice.save();
    };

    // The document type of a credit note already tells that the amounts are credited, so they have the same sign as on an
    // invoice: https://docs.peppol.eu/poacc/billing/3.0/bis/#_negative_invoices_and_credit_notes
    test.each([
        { type: 'Invoice', quantity: 'InvoicedQuantity', sign: 1 as const },
        { type: 'CreditNote', quantity: 'CreditedQuantity', sign: -1 as const },
    ])('the amounts of a $type match its lines', async ({ type, quantity, sign }) => {
        const invoice = await buildInvoiceFor(
            Company.create({
                name: 'Customer BV',
                VATNumber: 'BE0123456749',
                companyNumber: '0123456749',
                address: belgianAddress(),
            }),
        );
        await setLines(invoice, sign);

        const xml = await InvoiceXMlService.buildXml(invoice);
        const getAmounts = (tag: string) =>
            [...xml.matchAll(new RegExp(`<cbc:${tag}[^>]*>([^<]*)<`, 'g'))].map((m) =>
                Number(m[1]),
            );

        expect(xml).toContain(`<${type} `);
        const lines = xml
            .split(`<cac:${type}Line>`)
            .slice(1)
            .map((line) =>
                [quantity, 'PriceAmount', 'LineExtensionAmount'].map((tag) =>
                    Number(line.match(new RegExp(`<cbc:${tag}[^>]*>([^<]*)<`))![1]),
                ),
            );
        expect(lines).toHaveLength(2);
        expect(lines).toEqual(
            expect.arrayContaining([
                [7, 10, 70],
                [-3, 5, -15],
            ]),
        );
        expect(getAmounts('LineExtensionAmount')[0]).toBe(55);
        expect(getAmounts('TaxExclusiveAmount')).toEqual([55]);
        expect(getAmounts('TaxableAmount')).toEqual([55]);
        expect(getAmounts('TaxAmount')).toEqual([11.55, 11.55]);
        expect(getAmounts('TaxInclusiveAmount')).toEqual([66.55]);
        expect(getAmounts('PrepaidAmount')).toEqual([66.56]);
        expect(getAmounts('PayableRoundingAmount')).toEqual([0.01]);
        expect(getAmounts('PayableAmount')).toEqual([0]);

        const payment = new Payment();
        payment.organizationId = invoice.organizationId;
        payment.invoiceId = invoice.id;
        payment.method = PaymentMethod.Transfer;
        payment.status = PaymentStatus.Pending;
        payment.price = invoice.totalWithVAT;
        await payment.save();

        const unpaidXml = await InvoiceXMlService.buildXml(invoice);
        expect(unpaidXml).toContain('<cbc:PrepaidAmount currencyID="EUR">0<');
        expect(unpaidXml).toContain('<cbc:PayableAmount currencyID="EUR">66.56<');
    });
});
