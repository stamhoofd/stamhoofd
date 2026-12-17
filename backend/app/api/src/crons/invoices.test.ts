import type { BalanceItem, Organization } from '@stamhoofd/models';
import { setExceptionReporter, SimpleError } from '@stamhoofd/common-errors';
import {
    BalanceItemFactory,
    BalanceItemPayment,
    EmailTemplateFactory,
    Invoice,
    OrganizationFactory,
    Payment,
} from '@stamhoofd/models';
import { EmailMocker } from '@stamhoofd/email';
import { InvoiceCounter } from '@stamhoofd/models/helpers/InvoiceCounter.js';
import {
    Company,
    EmailTemplateType,
    PaymentCustomer,
    PaymentMethod,
    PaymentStatus,
    PaymentType,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { InvoiceService } from '../services/InvoiceService.js';
import { createInvoicesFor } from './invoices.js';

describe('Cron.invoices', () => {
    const startOfMonth = () => Formatter.luxon().startOf('month');
    const lastMonth = () => startOfMonth().minus({ day: 15 }).toJSDate();

    beforeEach(() => {
        InvoiceCounter.clearAll();
    });

    const createBalanceItem = async (organization: Organization, unitPrice: number) => {
        const balanceItem = await new BalanceItemFactory({
            organizationId: organization.id,
            amount: 1,
            unitPrice,
        }).create();
        balanceItem.VATPercentage = 0;
        await balanceItem.save();
        return balanceItem;
    };

    const init = async ({ unitPrice = 10_0000 }: { unitPrice?: number } = {}) => {
        const organization = await new OrganizationFactory({}).create();
        organization.meta.companies = [Company.create({ name: 'Seller' })];
        organization.meta.invoicesEnabled = true;
        await organization.save();

        const payingOrganization = await new OrganizationFactory({}).create();
        const customer = PaymentCustomer.create({
            company: Company.create({ name: 'Paying club' }),
        });
        const balanceItem = await createBalanceItem(organization, unitPrice);

        return { organization, payingOrganization, customer, balanceItem };
    };

    const createPayment = async ({
        organization,
        payingOrganization,
        customer,
        balanceItem,
        price,
        paidAt,
        type = PaymentType.Payment,
    }: {
        organization: Organization;
        payingOrganization: Organization;
        customer: PaymentCustomer;
        balanceItem: BalanceItem;
        price: number;
        paidAt: Date;
        type?: PaymentType;
    }) => {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.payingOrganizationId = payingOrganization.id;
        payment.customer = customer;
        payment.method = PaymentMethod.Bancontact;
        payment.status = PaymentStatus.Succeeded;
        payment.type = type;
        payment.price = price;
        payment.paidAt = paidAt;
        await payment.save();

        const balanceItemPayment = new BalanceItemPayment();
        balanceItemPayment.balanceItemId = balanceItem.id;
        balanceItemPayment.paymentId = payment.id;
        balanceItemPayment.organizationId = organization.id;
        balanceItemPayment.price = price;
        await balanceItemPayment.save();

        return payment;
    };

    test('all payments before the current month are invoiced together', async () => {
        const context = await init();
        const current = await createPayment({
            ...context,
            price: 10_0000,
            paidAt: startOfMonth().toJSDate(),
        });
        const last = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 10_0000),
            price: 10_0000,
            paidAt: startOfMonth().minus({ second: 1 }).toJSDate(),
        });
        const old = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 10_0000),
            price: 10_0000,
            paidAt: startOfMonth().minus({ month: 6 }).toJSDate(),
        });

        await createInvoicesFor(context.organization);

        expect((await Payment.getByID(current.id))!.invoiceId).toBeNull();

        const invoiceId = (await Payment.getByID(last.id))!.invoiceId;
        expect(invoiceId).not.toBeNull();
        expect((await Payment.getByID(old.id))!.invoiceId).toBe(invoiceId);
        const invoice = (await Invoice.getByID(invoiceId!))!;
        expect(invoice.isReceipt).toBe(false);
        expect(invoice.number).toBe('000001');
        expect(invoice.totalWithVAT).toBe(20_0000);
    });

    test('a payment below four euro is invoiced', async () => {
        const context = await init({ unitPrice: 3_0000 });
        const payment = await createPayment({ ...context, price: 3_0000, paidAt: lastMonth() });

        await createInvoicesFor(context.organization);

        expect((await Payment.getByID(payment.id))!.invoiceId).not.toBeNull();
    });

    test('the payment limit applies per paying organization, so no payer is skipped', async () => {
        const context = await init();
        const otherPayer = {
            ...context,
            payingOrganization: await new OrganizationFactory({}).create(),
            customer: PaymentCustomer.create({
                company: Company.create({ name: 'Other paying club' }),
            }),
        };

        const payments: Payment[][] = [];
        for (const payer of [context, otherPayer]) {
            const created: Payment[] = [];
            for (const days of [3, 2, 1]) {
                created.push(
                    await createPayment({
                        ...payer,
                        balanceItem: await createBalanceItem(context.organization, 10_0000),
                        price: 10_0000,
                        paidAt: startOfMonth().minus({ days }).toJSDate(),
                    }),
                );
            }
            payments.push(created);
        }

        await createInvoicesFor(context.organization, { maxPaymentsPerPayer: 2 });

        for (const [oldest, older, newest] of payments) {
            const invoiceId = (await Payment.getByID(oldest.id))!.invoiceId;
            expect(invoiceId).not.toBeNull();
            expect((await Payment.getByID(older.id))!.invoiceId).toBe(invoiceId);
            expect((await Payment.getByID(newest.id))!.invoiceId).toBeNull();
        }
    });

    test('reports an unexpected invoice defect once and keeps expected invoice rejections local', async () => {
        const context = await init();
        await new EmailTemplateFactory({
            type: EmailTemplateType.InvoiceGenerationErrors,
        }).create();
        const payment = await createPayment({ ...context, price: 10_0000, paidAt: lastMonth() });
        const unexpected = new Error('private invoice failure');
        const expected = new SimpleError({ code: 'invoice_rejected', message: 'Expected refusal' });
        const report = vi.fn();
        const create = vi
            .spyOn(InvoiceService, 'createFrom')
            .mockRejectedValueOnce(unexpected)
            .mockRejectedValueOnce(expected);
        setExceptionReporter(report);
        try {
            await createInvoicesFor(context.organization);
            await createInvoicesFor(context.organization);
            expect(create).toHaveBeenCalledTimes(2);
            expect(report.mock.calls).toEqual([['backend.invoice.create', unexpected]]);
            expect((await Payment.getByID(payment.id))?.invoiceId).toBeNull();
        } finally {
            setExceptionReporter(undefined);
            create.mockRestore();
        }
    });

    test('a refund on its own is booked with a credit note', async () => {
        const context = await init({ unitPrice: -10_0000 });
        const refund = await createPayment({
            ...context,
            price: -10_0000,
            paidAt: lastMonth(),
            type: PaymentType.Refund,
        });

        await createInvoicesFor(context.organization);

        const invoiceId = (await Payment.getByID(refund.id))!.invoiceId;
        expect(invoiceId).not.toBeNull();
        const creditNote = (await Invoice.getByID(invoiceId!))!;
        expect(creditNote.isReceipt).toBe(false);
        expect(creditNote.totalWithVAT).toBe(-10_0000);
    });

    test('payments on different balance items that sum to zero are skipped without an error', async () => {
        const context = await init();
        const refundedItem = await createBalanceItem(context.organization, -10_0000);
        const payment = await createPayment({ ...context, price: 10_0000, paidAt: lastMonth() });
        const refund = await createPayment({
            ...context,
            balanceItem: refundedItem,
            price: -10_0000,
            paidAt: lastMonth(),
            type: PaymentType.Refund,
        });

        const emailsBefore = (await EmailMocker.transactional.getSucceededEmails()).length;
        await createInvoicesFor(context.organization);

        // Goods moved, so this needs a zero invoice, which is not supported yet
        expect((await Payment.getByID(payment.id))!.invoiceId).toBeNull();
        expect((await Payment.getByID(refund.id))!.invoiceId).toBeNull();
        expect(
            (await Invoice.select().where('organizationId', context.organization.id).fetch())
                .length,
        ).toBe(0);
        expect((await EmailMocker.transactional.getSucceededEmails()).length).toBe(emailsBefore);
    });

    test('a payment and its refund are booked with a zero receipt instead of an invoice and a credit note', async () => {
        const context = await init();
        const payment = await createPayment({ ...context, price: 10_0000, paidAt: lastMonth() });
        const refund = await createPayment({
            ...context,
            price: -10_0000,
            paidAt: lastMonth(),
            type: PaymentType.Refund,
        });

        await createInvoicesFor(context.organization);

        const invoiceId = (await Payment.getByID(payment.id))!.invoiceId;
        expect(invoiceId).not.toBeNull();
        expect((await Payment.getByID(refund.id))!.invoiceId).toBe(invoiceId);

        const receipt = (await Invoice.getByID(invoiceId!))!;
        expect(receipt.isReceipt).toBe(true);
        expect(receipt.number).toBe('BON-000001');
        expect(receipt.totalWithVAT).toBe(0);
        expect(receipt.pdf).not.toBeNull();
        expect(receipt.xml).toBeNull();

        const { invoicedBalanceItems } = await Invoice.loadBalanceItems([receipt]);
        expect(invoicedBalanceItems.length).toBe(0);
    });
});
