import type { BalanceItem, Organization } from '@stamhoofd/models';
import { setExceptionReporter, SimpleError } from '@stamhoofd/common-errors';
import {
    BalanceItemFactory,
    BalanceItemPayment,
    EmailTemplateFactory,
    Invoice,
    OrganizationFactory,
    Payment,
    UserFactory,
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
    Permissions,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { Formatter } from '@stamhoofd/utility';
import { DateTime } from 'luxon';
import { InvoiceService } from '../services/InvoiceService.js';
import { createInvoicesFor, MONTHLY_INVOICE_DAY } from './invoices.js';

describe('Cron.invoices', () => {
    const brussels = (month: number, day: number, hour = 12) =>
        DateTime.fromObject({ year: 2026, month, day, hour }, { zone: Formatter.timezone });

    // After the monthly invoice day
    const now = brussels(12, 20).toJSDate();
    const startOfMonth = () => brussels(12, 1, 0);
    const lastMonth = () => startOfMonth().minus({ day: 15 }).toJSDate();
    const beforeMonthlyInvoiceDay = brussels(12, MONTHLY_INVOICE_DAY - 1, 23).toJSDate();
    const onMonthlyInvoiceDay = brussels(12, MONTHLY_INVOICE_DAY, 0).toJSDate();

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
        method = PaymentMethod.Bancontact,
    }: {
        organization: Organization;
        payingOrganization: Organization;
        customer: PaymentCustomer;
        balanceItem: BalanceItem;
        price: number;
        paidAt: Date;
        type?: PaymentType;
        method?: PaymentMethod;
    }) => {
        const payment = new Payment();
        payment.organizationId = organization.id;
        payment.payingOrganizationId = payingOrganization.id;
        payment.customer = customer;
        payment.method = method;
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

    const invoiceIdOf = async (payment: Payment) => (await Payment.getByID(payment.id))!.invoiceId;

    test('a payment of at least five euro is invoiced the day after it was paid', async () => {
        const context = await init({ unitPrice: 5_0000 });
        const payment = await createPayment({
            ...context,
            price: 5_0000,
            paidAt: brussels(12, 19, 10).toJSDate(),
        });

        await createInvoicesFor(context.organization, { now: brussels(12, 19, 23).toJSDate() });
        expect(await invoiceIdOf(payment)).toBeNull();

        await createInvoicesFor(context.organization, { now: brussels(12, 20, 0).toJSDate() });
        expect(await invoiceIdOf(payment)).not.toBeNull();
    });

    test('a refund of at least five euro is invoiced the day after it was paid', async () => {
        const context = await init({ unitPrice: -5_0000 });
        const refund = await createPayment({
            ...context,
            price: -5_0000,
            paidAt: brussels(12, 19).toJSDate(),
            type: PaymentType.Refund,
        });

        await createInvoicesFor(context.organization, { now });

        expect(await invoiceIdOf(refund)).not.toBeNull();
    });

    test('the monthly invoice day is after the fee payments of the previous month and before the VAT deadline', () => {
        // The last fee payments of the previous month are created on the 2nd
        expect(MONTHLY_INVOICE_DAY).toBeGreaterThanOrEqual(3);
        // Invoices are due by the 15th of the next month
        expect(MONTHLY_INVOICE_DAY).toBeLessThanOrEqual(15);
    });

    test('a refund below five euro waits for the monthly invoice', async () => {
        const context = await init({ unitPrice: -4_9900 });
        const refund = await createPayment({
            ...context,
            price: -4_9900,
            paidAt: brussels(12, 5).toJSDate(),
            type: PaymentType.Refund,
        });

        await createInvoicesFor(context.organization, { now });
        expect(await invoiceIdOf(refund)).toBeNull();

        await createInvoicesFor(context.organization, {
            now: DateTime.fromObject(
                { year: 2027, month: 1, day: MONTHLY_INVOICE_DAY },
                { zone: Formatter.timezone },
            ).toJSDate(),
        });
        expect(await invoiceIdOf(refund)).not.toBeNull();
    });

    test('payments below five euro wait for the monthly invoice', async () => {
        const context = await init({ unitPrice: 3_0000 });
        const current = await createPayment({
            ...context,
            price: 3_0000,
            paidAt: startOfMonth().toJSDate(),
        });
        const last = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 3_0000),
            price: 3_0000,
            paidAt: startOfMonth().minus({ second: 1 }).toJSDate(),
        });
        const old = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 3_0000),
            price: 3_0000,
            paidAt: startOfMonth().minus({ month: 6 }).toJSDate(),
        });

        await createInvoicesFor(context.organization, { now: beforeMonthlyInvoiceDay });
        expect(await invoiceIdOf(last)).toBeNull();

        // Payments of the month before last were already due on the previous monthly invoice day
        const oldInvoiceId = await invoiceIdOf(old);
        expect(oldInvoiceId).not.toBeNull();

        await createInvoicesFor(context.organization, { now: onMonthlyInvoiceDay });
        expect(await invoiceIdOf(current)).toBeNull();
        const invoiceId = await invoiceIdOf(last);
        expect(invoiceId).not.toBeNull();
        expect(invoiceId).not.toBe(oldInvoiceId);

        const invoice = (await Invoice.getByID(invoiceId!))!;
        expect(invoice.isReceipt).toBe(false);
        expect(invoice.totalWithVAT).toBe(3_0000);
    });

    test('AccountDeductions payments wait for the monthly invoice and are not added to daily invoices', async () => {
        const context = await init({ unitPrice: 20_0000 });
        const lastMonthDeduction = await createPayment({
            ...context,
            price: 20_0000,
            paidAt: startOfMonth().minus({ day: 1 }).toJSDate(),
            method: PaymentMethod.AccountDeductions,
        });
        const deduction = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 20_0000),
            price: 20_0000,
            paidAt: brussels(12, 2).toJSDate(),
            method: PaymentMethod.AccountDeductions,
        });
        const bancontact = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 10_0000),
            price: 10_0000,
            paidAt: brussels(12, 2).toJSDate(),
        });

        await createInvoicesFor(context.organization, { now: beforeMonthlyInvoiceDay });
        expect(await invoiceIdOf(lastMonthDeduction)).toBeNull();
        expect(await invoiceIdOf(deduction)).toBeNull();
        expect(await invoiceIdOf(bancontact)).not.toBeNull();

        await createInvoicesFor(context.organization, { now: onMonthlyInvoiceDay });
        expect(await invoiceIdOf(lastMonthDeduction)).not.toBeNull();
        expect(await invoiceIdOf(deduction)).toBeNull();
    });

    test('AccountDeductions payments are never on the same invoice as other payments', async () => {
        const context = await init({ unitPrice: 20_0000 });
        const create = async (price: number, method: PaymentMethod) =>
            await createPayment({
                ...context,
                balanceItem: await createBalanceItem(context.organization, price),
                price,
                paidAt: lastMonth(),
                method,
            });
        const deduction = await create(20_0000, PaymentMethod.AccountDeductions);
        const otherDeduction = await create(4_0000, PaymentMethod.AccountDeductions);
        const bancontact = await create(3_0000, PaymentMethod.Bancontact);
        const transfer = await create(2_0000, PaymentMethod.Transfer);

        await createInvoicesFor(context.organization, { now: onMonthlyInvoiceDay });

        const deductionInvoiceId = await invoiceIdOf(deduction);
        const paymentInvoiceId = await invoiceIdOf(bancontact);
        expect(deductionInvoiceId).not.toBeNull();
        expect(paymentInvoiceId).not.toBeNull();
        expect(paymentInvoiceId).not.toBe(deductionInvoiceId);
        expect(await invoiceIdOf(otherDeduction)).toBe(deductionInvoiceId);
        expect(await invoiceIdOf(transfer)).toBe(paymentInvoiceId);

        expect((await Invoice.getByID(deductionInvoiceId!))!.totalWithVAT).toBe(24_0000);
        expect((await Invoice.getByID(paymentInvoiceId!))!.totalWithVAT).toBe(5_0000);
    });

    test('an invoice of at most two cents waits three months', async () => {
        const context = await init({ unitPrice: 200 });
        const recent = await createPayment({
            ...context,
            price: 200,
            paidAt: brussels(9, MONTHLY_INVOICE_DAY, 1).toJSDate(),
            method: PaymentMethod.AccountDeductions,
        });

        const otherPayer = {
            ...context,
            payingOrganization: await new OrganizationFactory({}).create(),
            customer: PaymentCustomer.create({
                company: Company.create({ name: 'Other paying club' }),
            }),
        };
        const old = await createPayment({
            ...otherPayer,
            balanceItem: await createBalanceItem(context.organization, 200),
            price: 200,
            paidAt: brussels(9, MONTHLY_INVOICE_DAY - 1).toJSDate(),
            method: PaymentMethod.AccountDeductions,
        });

        await createInvoicesFor(context.organization, { now: onMonthlyInvoiceDay });
        expect(await invoiceIdOf(recent)).toBeNull();
        expect(await invoiceIdOf(old)).not.toBeNull();

        // The waiting invoice is made on the next monthly invoice day, not on the day it turns
        // three months old
        await createInvoicesFor(context.organization, { now: brussels(12, 31).toJSDate() });
        expect(await invoiceIdOf(recent)).toBeNull();

        await createInvoicesFor(context.organization, {
            now: DateTime.fromObject(
                { year: 2027, month: 1, day: MONTHLY_INVOICE_DAY },
                { zone: Formatter.timezone },
            ).toJSDate(),
        });
        expect(await invoiceIdOf(recent)).not.toBeNull();
    });

    test('a credit note of at most two cents waits three months', async () => {
        const context = await init({ unitPrice: -200 });
        const refund = await createPayment({
            ...context,
            price: -200,
            paidAt: brussels(11, 20).toJSDate(),
            type: PaymentType.Refund,
        });

        await createInvoicesFor(context.organization, { now: onMonthlyInvoiceDay });

        expect(await invoiceIdOf(refund)).toBeNull();
    });

    test('payments of at most two cents do not wait when they add up to more', async () => {
        const context = await init({ unitPrice: 100 });
        const fee = await createPayment({
            ...context,
            price: 100,
            paidAt: brussels(11, 20).toJSDate(),
            method: PaymentMethod.AccountDeductions,
        });
        const otherFee = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 200),
            price: 200,
            paidAt: brussels(11, 21).toJSDate(),
            method: PaymentMethod.AccountDeductions,
        });

        await createInvoicesFor(context.organization, { now: onMonthlyInvoiceDay });

        const invoiceId = await invoiceIdOf(fee);
        expect(invoiceId).not.toBeNull();
        expect(await invoiceIdOf(otherFee)).toBe(invoiceId);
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

        await createInvoicesFor(context.organization, { maxPaymentsPerPayer: 2, now });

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
            await createInvoicesFor(context.organization, { now });
            await createInvoicesFor(context.organization, { now });
            expect(create).toHaveBeenCalledTimes(2);
            expect(report.mock.calls).toEqual([['backend.invoice.create', unexpected]]);
            expect((await Payment.getByID(payment.id))?.invoiceId).toBeNull();
        } finally {
            setExceptionReporter(undefined);
            create.mockRestore();
        }
    });

    test('[Regression] a known invoice error is emailed weekly instead of daily', async () => {
        const context = await init();
        await new EmailTemplateFactory({
            type: EmailTemplateType.InvoiceGenerationErrors,
        }).create();
        await new UserFactory({
            organization: context.organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const create = vi
            .spyOn(InvoiceService, 'createFrom')
            .mockRejectedValue(new SimpleError({ code: 'invoice_rejected', message: 'Refused' }));
        const emailsOn = async (day: number, previousDay = day - 1) => {
            const before = (await EmailMocker.transactional.getSucceededEmails()).length;
            await createInvoicesFor(context.organization, {
                now: brussels(12, day).toJSDate(),
                previousRun: brussels(12, previousDay).toJSDate(),
            });
            return (await EmailMocker.transactional.getSucceededEmails()).length - before;
        };

        try {
            // Paid on Tuesday
            const paidAt = brussels(12, 15).toJSDate();
            const payment = await createPayment({ ...context, price: 10_0000, paidAt });

            expect(await emailsOn(16)).toBe(1);
            expect(await emailsOn(17)).toBe(0);
            expect(await emailsOn(20)).toBe(0);
            expect(await emailsOn(21)).toBe(1);
            expect(await emailsOn(22)).toBe(0);
            expect(create).toHaveBeenCalledTimes(5);

            // Monday without a completed run
            expect(await emailsOn(22, 20)).toBe(1);

            // Tried for the first time on the monthly invoice day (a Saturday)
            payment.price = 1_0000;
            payment.paidAt = lastMonth();
            await payment.save();
            expect(await emailsOn(MONTHLY_INVOICE_DAY)).toBe(1);
            expect(await emailsOn(MONTHLY_INVOICE_DAY + 1)).toBe(0);
        } finally {
            create.mockRestore();
        }
    });

    test('[Regression] an error of a payment that succeeded days after its paid date is emailed the first time', async () => {
        const context = await init();
        await new EmailTemplateFactory({
            type: EmailTemplateType.InvoiceGenerationErrors,
        }).create();
        await new UserFactory({
            organization: context.organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const create = vi
            .spyOn(InvoiceService, 'createFrom')
            .mockRejectedValue(new SimpleError({ code: 'invoice_rejected', message: 'Refused' }));
        const emailsOn = async (day: number) => {
            const before = (await EmailMocker.transactional.getSucceededEmails()).length;
            await createInvoicesFor(context.organization, { now: brussels(12, day).toJSDate() });
            return (await EmailMocker.transactional.getSucceededEmails()).length - before;
        };

        try {
            // Mollie reports on Thursday that a refund of Tuesday succeeded
            await createPayment({
                ...context,
                price: -10_0000,
                paidAt: brussels(12, 15).toJSDate(),
                type: PaymentType.Refund,
            });

            expect(await emailsOn(18)).toBe(1);
            expect(await emailsOn(19)).toBe(0);
        } finally {
            create.mockRestore();
        }
    });

    test('an error after the payments were linked to the invoice is not emailed every day', async () => {
        const context = await init();
        await new EmailTemplateFactory({
            type: EmailTemplateType.InvoiceGenerationErrors,
        }).create();
        await new UserFactory({
            organization: context.organization,
            permissions: Permissions.create({ level: PermissionLevel.Full }),
        }).create();
        const assign = vi
            .spyOn(InvoiceCounter, 'assignNextNumber')
            .mockRejectedValue(new SimpleError({ code: 'failed', message: 'Failed' }));
        const emailsOn = async (daysFromNow: number) => {
            const before = (await EmailMocker.transactional.getSucceededEmails()).length;
            await createInvoicesFor(context.organization, {
                now: monday.plus({ days: daysFromNow }).toJSDate(),
            });
            return (await EmailMocker.transactional.getSucceededEmails()).length - before;
        };
        // Linking changes the payment at the real time
        const monday = DateTime.now().setZone(Formatter.timezone).startOf('week').set({ hour: 12 });

        try {
            await createPayment({
                ...context,
                price: 10_0000,
                paidAt: monday.minus({ days: 10 }).toJSDate(),
            });

            expect(await emailsOn(0)).toBe(1);
            // Skip the monthly invoice day, which always sends a reminder
            const days = [1, 2, 3].filter(
                (day) => monday.plus({ days: day }).day !== MONTHLY_INVOICE_DAY,
            );
            for (const day of days) {
                expect(await emailsOn(day)).toBe(0);
            }
            expect(assign).toHaveBeenCalledTimes(1 + days.length);
        } finally {
            assign.mockRestore();
        }
    });

    test('[Regression] a payment is invoiced together with its refund below five euro', async () => {
        // The refund lowered the amount due from 10 to 7 euro
        const context = await init({ unitPrice: 7_0000 });
        const payment = await createPayment({
            ...context,
            price: 10_0000,
            paidAt: brussels(12, 19, 10).toJSDate(),
        });
        const refund = await createPayment({
            ...context,
            price: -3_0000,
            paidAt: brussels(12, 19, 11).toJSDate(),
            type: PaymentType.Refund,
        });
        const unrelated = await createPayment({
            ...context,
            balanceItem: await createBalanceItem(context.organization, 3_0000),
            price: 3_0000,
            paidAt: brussels(12, 19).toJSDate(),
        });

        await createInvoicesFor(context.organization, { now });

        const invoiceId = await invoiceIdOf(payment);
        expect(invoiceId).not.toBeNull();
        expect(await invoiceIdOf(refund)).toBe(invoiceId);
        expect(await invoiceIdOf(unrelated)).toBeNull();
        expect((await Invoice.getByID(invoiceId!))!.totalWithVAT).toBe(7_0000);
    });

    test('[Regression] a payment is invoiced together with its refund of the day after', async () => {
        const context = await init({ unitPrice: 7_0000 });
        const payment = await createPayment({
            ...context,
            price: 10_0000,
            paidAt: brussels(12, 19).toJSDate(),
        });
        const refund = await createPayment({
            ...context,
            price: -3_0000,
            paidAt: brussels(12, 20, 1).toJSDate(),
            type: PaymentType.Refund,
        });

        await createInvoicesFor(context.organization, { now });

        const invoiceId = await invoiceIdOf(payment);
        expect(invoiceId).not.toBeNull();
        expect(await invoiceIdOf(refund)).toBe(invoiceId);
    });

    test('a small payment that was paid too much does not block the invoice of the first payment', async () => {
        const context = await init();
        const payment = await createPayment({
            ...context,
            price: 10_0000,
            paidAt: brussels(12, 18).toJSDate(),
        });
        const paidTooMuch = await createPayment({
            ...context,
            price: 3_0000,
            paidAt: brussels(12, 19).toJSDate(),
        });

        await createInvoicesFor(context.organization, { now });

        expect(await invoiceIdOf(payment)).not.toBeNull();
        expect(await invoiceIdOf(paidTooMuch)).toBeNull();
    });

    test('the refund of another payer or company is never added to an invoice', async () => {
        const context = await init();
        const payment = await createPayment({
            ...context,
            price: 10_0000,
            paidAt: brussels(12, 19).toJSDate(),
        });
        const refund = {
            ...context,
            price: -3_0000,
            paidAt: brussels(12, 19).toJSDate(),
            type: PaymentType.Refund,
        };
        const others = [
            await createPayment({
                ...refund,
                payingOrganization: await new OrganizationFactory({}).create(),
            }),
            await createPayment({
                ...refund,
                customer: PaymentCustomer.create({
                    company: Company.create({ name: 'Other', companyNumber: '0123456789' }),
                }),
            }),
            await createPayment({ ...refund, method: PaymentMethod.AccountDeductions }),
        ];

        await createInvoicesFor(context.organization, { now });

        expect(await invoiceIdOf(payment)).not.toBeNull();
        for (const other of others) {
            expect(await invoiceIdOf(other)).toBeNull();
        }
    });

    test('[Regression] a payment is invoiced together with the payments its refund also belongs to', async () => {
        const context = await init({ unitPrice: 9_0000 });
        const smallItem = await createBalanceItem(context.organization, 2_0000);
        const payment = await createPayment({
            ...context,
            price: 10_0000,
            paidAt: brussels(12, 18).toJSDate(),
        });
        const smallPayment = await createPayment({
            ...context,
            balanceItem: smallItem,
            price: 3_0000,
            paidAt: brussels(12, 18).toJSDate(),
        });
        // Refunds one euro of both
        const refund = await createPayment({
            ...context,
            price: -1_0000,
            paidAt: brussels(12, 19).toJSDate(),
            type: PaymentType.Refund,
        });
        refund.price = -2_0000;
        await refund.save();
        const refundOfSmallItem = new BalanceItemPayment();
        refundOfSmallItem.balanceItemId = smallItem.id;
        refundOfSmallItem.paymentId = refund.id;
        refundOfSmallItem.organizationId = context.organization.id;
        refundOfSmallItem.price = -1_0000;
        await refundOfSmallItem.save();

        await createInvoicesFor(context.organization, { now });

        const invoiceId = await invoiceIdOf(payment);
        expect(invoiceId).not.toBeNull();
        expect(await invoiceIdOf(smallPayment)).toBe(invoiceId);
        expect(await invoiceIdOf(refund)).toBe(invoiceId);
        expect((await Invoice.getByID(invoiceId!))!.totalWithVAT).toBe(11_0000);
    });

    test('a refund on its own is booked with a credit note', async () => {
        const context = await init({ unitPrice: -10_0000 });
        const refund = await createPayment({
            ...context,
            price: -10_0000,
            paidAt: lastMonth(),
            type: PaymentType.Refund,
        });

        await createInvoicesFor(context.organization, { now });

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
        await createInvoicesFor(context.organization, { now });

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

        await createInvoicesFor(context.organization, { now });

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
