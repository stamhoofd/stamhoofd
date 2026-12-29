import { logs } from '@opentelemetry/api';
import {
    isSimpleError,
    isSimpleErrors,
    reportException,
    SimpleError,
} from '@stamhoofd/common-errors';
import type { Organization, User } from '@stamhoofd/models';
import { BalanceItem, Invoice, Payment } from '@stamhoofd/models';
import { InvoiceCounter } from '@stamhoofd/models/helpers/InvoiceCounter.js';
import { ProFormaInvoice } from '@stamhoofd/models/models/ProFormaInvoice.js';
import { SQL } from '@stamhoofd/node-sql';
import { QueueHandler } from '@stamhoofd/queues';
import type { OrganizationCheckout } from '@stamhoofd/structures';
import {
    BalanceItemStatus,
    BalanceItemType,
    InvoiceStruct,
    PaymentMethod,
    PaymentStatus,
} from '@stamhoofd/structures';
import { hasCompanyNumber } from '@stamhoofd/structures/billing/companyPaymentMethods.js';
import { CreditPurposeHelper } from '@stamhoofd/structures/billing/CreditBalance.js';
import type { PaymentMandate } from '@stamhoofd/structures/PaymentMandate.js';
import type { PayProFormaInvoiceRequest } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import { ProFormaInvoice as ProFormaInvoiceStruct } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { AuthenticatedStructures } from '../helpers/AuthenticatedStructures.js';
import { BalanceItemService } from './BalanceItemService.js';
import { CreditPaymentService } from './CreditPaymentService.js';
import { CreditService } from './CreditService.js';
import { InvoicePdfService } from './InvoicePdfService.js';
import { InvoiceService } from './InvoiceService.js';
import { OrganizationCheckoutService } from './OrganizationCheckoutService.js';
import { PaymentService } from './PaymentService.js';
import { VATService } from './VATService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class ProFormaInvoiceService {
    static async assertEnabled(
        sellingOrganization: Organization,
        payingOrganization: Organization,
    ) {
        await CreditService.assertEnabled(sellingOrganization, payingOrganization);

        if (!sellingOrganization.meta.invoicesEnabled) {
            throw new SimpleError({
                code: 'unavailable',
                message: 'Invoices are not enabled for this organization',
                human: $t('Betalen met credits of een bestelbon is hier niet mogelijk.'),
            });
        }
    }

    static async getStructures(models: ProFormaInvoice[]) {
        const payments = await AuthenticatedStructures.paymentsGeneral(
            (await this.getPayments(models)).filter((p) => p.status !== PaymentStatus.Failed),
            false,
        );
        const invoices = await AuthenticatedStructures.invoices(
            await Invoice.getByIDs(...models.flatMap((m) => (m.invoiceId ? [m.invoiceId] : []))),
        );
        return models.map((model) => {
            const struct = ProFormaInvoiceStruct.create({
                ...model,
                createdInvoice: invoices.find((i) => i.id === model.invoiceId) ?? null,
            });
            struct.invoice = model.invoice.clone();
            struct.invoice.payments = payments.filter(
                (p) => p.id === model.paymentId || p.id === model.onlinePaymentId,
            );
            return struct;
        });
    }

    private static async getPayments(models: ProFormaInvoice[]) {
        const ids = models.flatMap((model) => [model.paymentId, model.onlinePaymentId]);
        return await Payment.getByIDs(...ids.filter((id) => id !== null));
    }

    /**
     * The pro forma invoices that aren't paid yet, also when the invoice already exists. Requesting one never
     * postpones a charge, so outstanding amounts can be paid in another way in the meantime.
     */
    static async getOpen(organizationId: string, payingOrganizationId: string) {
        const proFormas = await ProFormaInvoice.select()
            .where('organizationId', organizationId)
            .where('payingOrganizationId', payingOrganizationId)
            .where('canceledAt', null)
            .orderBy('createdAt', 'DESC')
            .fetch();

        const ids = proFormas.flatMap((p) => p.invoice.items.map((item) => item.balanceItemId));
        const models = await BalanceItem.getByIDs(...Formatter.uniqueArray(ids));
        const allPayments = await this.getPayments(proFormas);

        return proFormas.filter((proForma) => {
            const payments = allPayments.filter(
                (p) => p.id === proForma.paymentId || p.id === proForma.onlinePaymentId,
            );
            if (payments.some((p) => p.status === PaymentStatus.Succeeded)) {
                return false;
            }
            if (proForma.invoiceId || payments.some((p) => p.status !== PaymentStatus.Failed)) {
                return true;
            }
            if (proForma.paymentId && !proForma.transferSuspendedAt) {
                // The transfer was canceled
                return false;
            }
            return this.getAmounts(proForma).every((line) =>
                this.isOpen(
                    line,
                    models.find((item) => item.id === line.id),
                ),
            );
        });
    }

    private static getAmounts(proForma: ProFormaInvoice) {
        const amounts = new Map<string, { id: string; amount: number; isPurchase: boolean }>();
        for (const item of proForma.invoice.items) {
            const id = item.balanceItemId;
            amounts.set(id, {
                id,
                amount: (amounts.get(id)?.amount ?? 0) + item.balanceInvoicedAmount,
                isPurchase: item.type === BalanceItemType.CreditPurchase,
            });
        }
        return [...amounts.values()];
    }

    private static isOpen(
        { amount, isPurchase }: { amount: number; isPurchase: boolean },
        model: BalanceItem | undefined,
    ) {
        // A purchase is created while converting, and stays hidden when that fails
        if (isPurchase && (!model || model.status === BalanceItemStatus.Hidden)) {
            return true;
        }
        return !!model && CreditPaymentService.isOpen(amount, model.priceOpen);
    }

    static async create({
        checkout,
        user,
        sellingOrganization,
        payingOrganization,
    }: {
        checkout: OrganizationCheckout;
        user: User;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }): Promise<ProFormaInvoice> {
        if (
            checkout.purchases.packageBundles.length > 0 ||
            checkout.purchases.renewPackageIds.length > 0
        ) {
            throw new SimpleError({
                code: 'unavailable',
                message: 'Packages cannot be bought with a pro forma invoice',
                human: $t(
                    'Functionaliteiten kan je niet rechtstreeks met een bestelbon betalen. Koop eerst credits aan met je bestelbon.',
                ),
            });
        }

        await CreditPaymentService.refundOverpaid(sellingOrganization, payingOrganization);

        let balanceItems = new Map<BalanceItem, number>();

        if (checkout.purchases.credits) {
            const purchase = CreditService.createPurchase({
                credits: checkout.purchases.credits,
                description: CreditPurposeHelper.getDescription(checkout.purchases.creditPurposes),
                sellingOrganization,
                payingOrganization,
                company: checkout.customer?.company,
            });
            purchase.id = uuidv4();
            // Created when the pro forma invoice is paid or converted
            purchase.disableSave();
            balanceItems.set(purchase, purchase.priceWithVAT);
        }

        const selectedBalances = await OrganizationCheckoutService.getSelectedBalances({
            checkout,
            sellingOrganization,
            payingOrganization,
            onlyInvoiced: true,
        });
        for (const [item, amount] of selectedBalances) {
            balanceItems.set(item, amount);
        }

        if (balanceItems.size === 0) {
            throw new SimpleError({
                code: 'missing_data',
                message: 'Checkout was empty',
                human: $t('%1L2'),
            });
        }

        const { price, roundingAmount } = PaymentService.calculateTotalPrice({
            balanceItems,
            organization: sellingOrganization,
        });
        await BalanceItemService.applyDiscountsToCheckout({
            totalPrice: price - roundingAmount,
            onlyReceived: await OrganizationCheckoutService.needsReceivedMoney({
                checkout,
                sellingOrganization,
                payingOrganization,
            }),
            onlyInvoiced: true,
            balanceItems,
            sellingOrganizationId: sellingOrganization.id,
            payingOrganizationId: payingOrganization.id,
        });

        const allBalanceItems = balanceItems;
        if (checkout.creditsPrice > 0) {
            balanceItems = await CreditPaymentService.getRemaining({
                creditsPrice: checkout.creditsPrice,
                balanceItems,
                price: PaymentService.calculateTotalPrice({
                    balanceItems,
                    organization: sellingOrganization,
                }).price,
                sellingOrganization,
                payingOrganization,
            });
        }

        const { invoice, payment } = await PaymentService.createProForma({
            balanceItems,
            checkout,
            user,
            organization: sellingOrganization,
            payingOrganization,
        });

        if (!invoice) {
            throw new SimpleError({
                code: 'missing_vat',
                message: 'Cannot create an invoice for balance items without VAT percentage',
                human: $t(
                    'Voor deze openstaande bedragen kan geen factuur gemaakt worden, omdat het btw-tarief ontbreekt.',
                ),
            });
        }

        if (payment.price <= 0) {
            throw new SimpleError({
                code: 'nothing_to_pay',
                message: 'Cannot create a pro forma invoice without a price',
                human: $t('Er is niets te betalen, dus een pro forma factuur is niet nodig.'),
            });
        }

        if (!hasCompanyNumber(invoice.customer.company)) {
            throw new SimpleError({
                code: 'missing_company_number',
                message:
                    'Pro forma invoices are only available for companies with a company number',
                human: $t(
                    'Een pro forma factuur aanvragen kan enkel met een ondernemingsnummer. Vul het aan bij je facturatiegegevens.',
                ),
            });
        }

        const configuration = sellingOrganization.meta.registrationPaymentConfiguration;
        if (
            !configuration
                .getAvailablePaymentMethods({ amount: payment.price, customer: invoice.customer })
                .includes(PaymentMethod.Transfer)
        ) {
            throw new SimpleError({
                code: 'invalid_payment_method',
                message: 'The invoice of a pro forma invoice can always be paid via transfer',
                human: $t('Betalen via overschrijving is niet mogelijk voor dit bedrag.'),
            });
        }

        // A purchase order for an amount that can't be invoiced is useless
        await InvoiceService.validateCustomer(invoice);

        invoice.organizationId = sellingOrganization.id;
        invoice.payingOrganizationId = payingOrganization.id;
        // Only used to calculate the prices: it isn't a real payment
        invoice.payments = [];

        const proForma = new ProFormaInvoice();
        proForma.organizationId = sellingOrganization.id;
        proForma.payingOrganizationId = payingOrganization.id;
        proForma.userId = user.id;
        proForma.invoice = invoice;
        proForma.credits = checkout.purchases.credits;

        await this.saveWithPdf(proForma, sellingOrganization);

        if (checkout.creditsPrice > 0) {
            // Only lowers outstanding amounts, so this doesn't have to wait for the payment of the pro forma invoice
            try {
                await CreditPaymentService.payPart({
                    creditsPrice: checkout.creditsPrice,
                    balanceItems: allBalanceItems,
                    price: PaymentService.calculateTotalPrice({
                        balanceItems: allBalanceItems,
                        organization: sellingOrganization,
                    }).price,
                    reserve: false,
                    sellingOrganization,
                    payingOrganization,
                    customer: invoice.customer,
                });
            } catch (e) {
                await proForma.delete();
                throw e;
            }
        }
        return proForma;
    }

    /**
     * The pro forma invoice of a transfer, so it can still be converted to an invoice before paying. Never throws,
     * because the transfer can be paid without it.
     */
    static async createForPayment({
        payment,
        checkout,
        user,
        sellingOrganization,
        payingOrganization,
    }: {
        payment: Payment;
        checkout: OrganizationCheckout;
        user: User;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }): Promise<ProFormaInvoice | null> {
        if (
            payment.method !== PaymentMethod.Transfer ||
            payment.price <= 0 ||
            !payment.customer ||
            !sellingOrganization.meta.invoicesEnabled ||
            !(await CreditService.isEnabled(sellingOrganization, payingOrganization))
        ) {
            return null;
        }

        try {
            const invoice = InvoiceStruct.create({
                organizationId: sellingOrganization.id,
                seller: VATService.getDefaultCompanyForOrganization(sellingOrganization),
                customer: payment.customer,
                payments: await AuthenticatedStructures.paymentsGeneral([payment], false),
            });
            invoice.buildFromPayments();
            invoice.payments = [];

            const proForma = new ProFormaInvoice();
            proForma.organizationId = sellingOrganization.id;
            proForma.payingOrganizationId = payingOrganization.id;
            proForma.userId = user.id;
            proForma.invoice = invoice;
            proForma.credits = checkout.purchases.credits;
            proForma.paymentId = payment.id;
            await this.saveWithPdf(proForma, sellingOrganization);
            return proForma;
        } catch (error) {
            if (
                (isSimpleError(error) || isSimpleErrors(error)) &&
                error.hasCode('balance_item_without_vat_percentage')
            ) {
                // Can't be invoiced yet
                return null;
            }
            void reportException({
                error,
                boundary: 'backend.pro_forma_invoice.create',
                logger,
                body: 'Failed to create the pro forma invoice of a transfer',
            });
            return null;
        }
    }

    private static async saveWithPdf(proForma: ProFormaInvoice, organization: Organization) {
        await this.saveWithNumber(proForma, organization);
        try {
            await InvoicePdfService.generateProFormaPdf(proForma);
        } catch (e) {
            await proForma.delete();
            throw e;
        }
    }

    private static async saveWithNumber(proForma: ProFormaInvoice, organization: Organization) {
        const settings = organization.privateMeta.invoiceSettings;

        await QueueHandler.schedule({
            queue: 'pro-forma-invoice/numbers',
            id: organization.id,
            handler: async () => {
                // Never starts a new series, because the number doesn't always contain the year
                const last = await ProFormaInvoice.select()
                    .where('organizationId', organization.id)
                    .orderBy('createdAt', 'DESC')
                    .first(false);
                // Not sorted by number, because PRO-10 comes before PRO-9 in the database
                const sameTime = last
                    ? await ProFormaInvoice.select()
                          .where('organizationId', organization.id)
                          .where('createdAt', last.createdAt)
                          .fetch()
                    : [];

                const date = new Date();
                date.setMilliseconds(0);
                const lastNumber = Math.max(
                    0,
                    ...sameTime.map((p) => InvoiceCounter.parseNumber(settings, p.number) ?? 0),
                );

                proForma.createdAt = date;
                proForma.number = InvoiceCounter.formatNumber(settings, lastNumber + 1, date, {
                    isProForma: true,
                });
                await proForma.save();
            },
        });
    }

    /** Saves the number until the invoice is created */
    static async setPurchaseOrderNumber({
        purchaseOrderNumber,
        ...options
    }: {
        proFormaId: string;
        purchaseOrderNumber: string | null;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }): Promise<ProFormaInvoice> {
        return await CreditPaymentService.runLocked(
            options.sellingOrganization,
            options.payingOrganization,
            async () =>
                await this.savePurchaseOrderNumber(
                    await this.getForPayer(options),
                    purchaseOrderNumber,
                ),
        );
    }

    /** Throws when the invoice exists, also when it is being created without the number */
    private static async savePurchaseOrderNumber(
        proForma: ProFormaInvoice,
        purchaseOrderNumber: string | null,
    ) {
        const number = this.validatePurchaseOrderNumber(purchaseOrderNumber);
        return await QueueHandler.schedule({
            ...this.getInvoiceQueue(proForma),
            handler: async () => {
                const current = await ProFormaInvoice.getByID(proForma.id, true);
                await this.adoptInvoice(current);
                if (current.invoiceId) {
                    throw this.alreadyConvertedError();
                }
                current.purchaseOrderNumber = number;
                await current.save();
                return current;
            },
        });
    }

    /**
     * The buyer and a received payment can both create the invoice at the same time. Not the lock of
     * CreditPaymentService: that one waits for the locks of payments, which can be held here.
     */
    private static getInvoiceQueue(proForma: ProFormaInvoice) {
        return { queue: 'pro-forma-invoice/create-invoice', id: proForma.id };
    }

    /**
     * Creates the official invoice before it is paid, which requires a purchase order number. It can always be paid via transfer, and also online with `pay`.
     * When this fails halfway, it can be called again.
     */
    static async convertToInvoice({
        proFormaId,
        purchaseOrderNumber,
        user,
        sellingOrganization,
        payingOrganization,
    }: {
        proFormaId: string;
        purchaseOrderNumber: string | null;
        user: User;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }): Promise<{ invoice: Invoice; payment: Payment }> {
        if (!this.validatePurchaseOrderNumber(purchaseOrderNumber)) {
            throw new SimpleError({
                code: 'missing_purchase_order_number',
                message: 'An invoice before the payment requires a purchase order number',
                human: $t('Vul eerst je bestelbonnummer in.'),
                field: 'purchaseOrderNumber',
            });
        }

        await CreditPaymentService.refundOverpaid(sellingOrganization, payingOrganization);

        return await CreditPaymentService.runLocked(
            sellingOrganization,
            payingOrganization,
            async () => {
                let proForma = await this.getForPayer({
                    proFormaId,
                    sellingOrganization,
                    payingOrganization,
                });
                if (proForma.invoiceId) {
                    throw this.alreadyConvertedError();
                }

                proForma = await this.stopOnlinePayment(proForma, sellingOrganization);
                let payment = await this.getTransfer(proForma, sellingOrganization);
                if (proForma.invoiceId) {
                    throw this.alreadyConvertedError();
                }

                proForma = await this.savePurchaseOrderNumber(proForma, purchaseOrderNumber);

                if (!payment) {
                    await InvoiceService.validateCustomer(proForma.invoice);
                    ({ payment } = await this.createPayment({
                        proForma,
                        paymentMethod: PaymentMethod.Transfer,
                        user,
                        sellingOrganization,
                        payingOrganization,
                    }));
                    proForma.paymentId = payment.id;
                }
                await proForma.save();

                const invoice = await this.linkInvoice(proForma, payment, sellingOrganization);
                if (!invoice) {
                    throw this.alreadyPaidError();
                }
                return { invoice, payment };
            },
        );
    }

    /**
     * Pays the pro forma invoice, or its invoice when that already exists. Without an invoice, it is created as soon
     * as the payment succeeds. After a failed online payment, this can be called again.
     */
    static async pay({
        proFormaId,
        request,
        user,
        sellingOrganization,
        payingOrganization,
    }: {
        proFormaId: string;
        request: PayProFormaInvoiceRequest;
        user: User;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }): Promise<{
        proForma: ProFormaInvoice;
        payment: Payment;
        paymentUrl: string | null;
        paymentQRCode: string | null;
    }> {
        await CreditPaymentService.refundOverpaid(sellingOrganization, payingOrganization);

        return await CreditPaymentService.runLocked(
            sellingOrganization,
            payingOrganization,
            async () => {
                let proForma = await this.getForPayer({
                    proFormaId,
                    sellingOrganization,
                    payingOrganization,
                });
                proForma = await this.stopOnlinePayment(proForma, sellingOrganization);
                const transfer = await this.getTransfer(proForma, sellingOrganization);
                if (transfer?.status === PaymentStatus.Succeeded) {
                    throw this.alreadyPaidError();
                }

                if (!proForma.invoiceId) {
                    // Another administrator can have saved the number in the meantime
                    if (request.purchaseOrderNumber !== null) {
                        proForma = await this.savePurchaseOrderNumber(
                            proForma,
                            request.purchaseOrderNumber,
                        );
                    }
                    await InvoiceService.validateCustomer(proForma.invoice);
                }

                if (
                    !request.mandate &&
                    request.paymentMethod === PaymentMethod.Transfer &&
                    transfer
                ) {
                    await proForma.save();
                    return { proForma, payment: transfer, paymentUrl: null, paymentQRCode: null };
                }

                try {
                    if (transfer) {
                        await this.suspendTransfer(proForma, transfer.id, sellingOrganization);
                    }

                    const result = await this.createPayment({
                        proForma,
                        paymentMethod: request.paymentMethod,
                        mandate: request.mandate,
                        redirectUrl: request.redirectUrl,
                        cancelUrl: request.cancelUrl,
                        user,
                        sellingOrganization,
                        payingOrganization,
                    });

                    if (request.paymentMethod === PaymentMethod.Transfer) {
                        proForma.paymentId = result.payment.id;
                        await proForma.save();
                        await this.addTransferToPdf(proForma);
                    } else {
                        proForma.onlinePaymentId = result.payment.id;
                        await proForma.save();

                        if (
                            result.payment.status === PaymentStatus.Succeeded ||
                            result.payment.status === PaymentStatus.Failed
                        ) {
                            // A saved card can be charged immediately, before it was linked
                            await this.handlePaymentStatusUpdated(
                                result.payment,
                                sellingOrganization,
                            );
                            await CreditPaymentService.handlePaymentStatusUpdated(
                                result.payment,
                                sellingOrganization,
                            );
                            return {
                                proForma: await ProFormaInvoice.getByID(proForma.id, true),
                                ...result,
                            };
                        }

                        const received = transfer && (await Payment.getByID(transfer.id));
                        if (received && received.status === PaymentStatus.Succeeded) {
                            await this.stopOnlinePayment(proForma, sellingOrganization);
                            throw this.alreadyPaidError();
                        }
                    }
                    return { proForma, ...result };
                } catch (e) {
                    await this.restoreTransfer(proForma, sellingOrganization);
                    throw e;
                }
            },
        );
    }

    /**
     * Call this after the status of a payment changed. Never throws: the payment itself is already processed.
     */
    static async handlePaymentStatusUpdated(payment: Payment, organization: Organization) {
        if (!payment.payingOrganizationId) {
            return;
        }

        try {
            const proForma = await ProFormaInvoice.select()
                .where('organizationId', organization.id)
                .where(SQL.where('paymentId', payment.id).or('onlinePaymentId', payment.id))
                .where('canceledAt', null)
                .first(false);
            if (!proForma) {
                return;
            }

            if (payment.status === PaymentStatus.Succeeded) {
                await this.stopOtherPayment(proForma, payment, organization);
                if (!(await this.linkInvoice(proForma, payment, organization))) {
                    throw new Error('Pro forma invoice ' + proForma.id + ' is paid twice');
                }
            } else if (
                payment.status === PaymentStatus.Failed &&
                payment.id === proForma.onlinePaymentId
            ) {
                await this.restoreTransfer(proForma, organization);
            }
        } catch (error) {
            void reportException({
                error,
                boundary: 'backend.pro_forma_invoice.payment_updated',
                logger,
                body: 'Failed to update the pro forma invoice of a payment',
            });
        }
    }

    /**
     * Tries again for payments of which creating the invoice failed, so it still mentions the purchase order number.
     * Returns the payments with a purchase order number that failed again. The others can be on a normal invoice.
     */
    static async createMissingInvoices(
        organization: Organization,
    ): Promise<{ payment: Payment; error: unknown }[]> {
        const proFormas = await ProFormaInvoice.select()
            .join(
                SQL.join(Payment.table).where(
                    SQL.where(
                        SQL.column(Payment.table, 'id'),
                        SQL.column(ProFormaInvoice.table, 'paymentId'),
                    ).or(
                        SQL.column(Payment.table, 'id'),
                        SQL.column(ProFormaInvoice.table, 'onlinePaymentId'),
                    ),
                ),
            )
            .where('organizationId', organization.id)
            .where('canceledAt', null)
            .where(SQL.column(Payment.table, 'status'), PaymentStatus.Succeeded)
            .where(SQL.column(Payment.table, 'invoiceId'), null)
            .groupBy(SQL.column(ProFormaInvoice.table, 'id'))
            .fetch();
        const payments = (await this.getPayments(proFormas)).filter(
            (p) => p.status === PaymentStatus.Succeeded && !p.invoiceId,
        );

        const failed: { payment: Payment; error: unknown }[] = [];
        for (const payment of payments) {
            const proForma = proFormas.find(
                (p) => p.paymentId === payment.id || p.onlinePaymentId === payment.id,
            );
            if (!proForma) {
                continue;
            }
            try {
                await this.linkInvoice(proForma, payment, organization);
            } catch (error) {
                if (proForma.purchaseOrderNumber) {
                    failed.push({ payment, error });
                }
            }
        }
        return failed;
    }

    /**
     * Links the payment to the invoice of the pro forma invoice, and creates that invoice if it doesn't exist yet.
     * Returns null when another payment already paid it.
     */
    private static async linkInvoice(
        proForma: ProFormaInvoice,
        payment: Payment,
        organization: Organization,
    ): Promise<Invoice | null> {
        return await QueueHandler.schedule({
            ...this.getInvoiceQueue(proForma),
            handler: async () => {
                const current = await ProFormaInvoice.getByID(proForma.id, true);
                const { invoiceId } = await Payment.getByID(payment.id, true);
                await this.adoptInvoice(current);

                if (!current.invoiceId) {
                    return await this.createInvoice(current, payment, organization);
                }

                if (invoiceId !== current.invoiceId) {
                    const paid = await Payment.select()
                        .where('invoiceId', current.invoiceId)
                        .where('status', PaymentStatus.Succeeded)
                        .first(false);
                    if (paid) {
                        return null;
                    }
                }
                payment.invoiceId = current.invoiceId;
                await payment.save();
                return await Invoice.getByID(current.invoiceId, true);
            },
        });
    }

    /** The seller can also create the invoice of a payment, without using the pro forma invoice */
    private static async adoptInvoice(proForma: ProFormaInvoice) {
        if (proForma.invoiceId) {
            return;
        }
        const invoiceId = (await this.getPayments([proForma])).find((p) => p.invoiceId)?.invoiceId;
        if (invoiceId) {
            proForma.invoiceId = invoiceId;
            proForma.convertedAt = new Date();
            await proForma.save();
        }
    }

    /**
     * Only one of the transfer and the online payment should be received
     */
    private static async stopOtherPayment(
        proForma: ProFormaInvoice,
        paid: Payment,
        organization: Organization,
    ) {
        await this.adoptInvoice(proForma);
        if (paid.id === proForma.onlinePaymentId && proForma.paymentId) {
            const transfer = await Payment.getByID(proForma.paymentId);
            if (
                transfer?.status === PaymentStatus.Pending ||
                transfer?.status === PaymentStatus.Created
            ) {
                await this.suspendTransfer(proForma, transfer.id, organization);
            }
        }

        const { onlinePaymentId } = proForma;
        if (paid.id === proForma.paymentId && onlinePaymentId) {
            // Not awaited: an update of the online payment can be waiting for the lock of the transfer
            void QueueHandler.outsideQueues(() =>
                PaymentService.pollStatus(onlinePaymentId, organization, true),
            ).catch((error) => {
                void reportException({
                    error,
                    boundary: 'backend.pro_forma_invoice.cancel_online_payment',
                    logger,
                    body: 'Failed to cancel the online payment after receiving the transfer',
                });
            });
        }
    }

    private static async createInvoice(
        proForma: ProFormaInvoice,
        payment: Payment,
        organization: Organization,
    ) {
        const struct = InvoiceStruct.create({
            seller: proForma.invoice.seller,
            customer: proForma.invoice.customer,
            payments: await AuthenticatedStructures.paymentsGeneral([payment], false),
            reference: proForma.purchaseOrderNumber,
        });
        struct.buildFromPayments();

        try {
            const invoice = await InvoiceService.createFrom(organization, struct, {
                payments: [payment],
            });
            proForma.invoiceId = invoice.id;
            proForma.convertedAt = new Date();
            await proForma.save();
            return invoice;
        } catch (e) {
            if (!proForma.invoiceId && payment.invoiceId) {
                // The invoice is deleted again
                payment.invoiceId = null;
                await payment.save();
            }
            throw e;
        }
    }

    /**
     * An online payment replaces the transfer while it is pending: two pending payments would pay the amounts twice
     */
    private static async suspendTransfer(
        proForma: ProFormaInvoice,
        transferId: string,
        organization: Organization,
    ) {
        await this.failTransfer(transferId, organization, async (transfer) => {
            proForma.transferSuspendedAt = new Date();
            await proForma.save();
            // A payment with an invoice can't fail
            transfer.invoiceId = null;
            await transfer.save();
        });
    }

    /** Throws when the seller received the money in the meantime */
    private static async failTransfer(
        transferId: string,
        organization: Organization,
        prepare?: (transfer: Payment) => Promise<void>,
    ) {
        await QueueHandler.schedule({
            queue: 'payments',
            id: transferId,
            handler: async () => {
                const transfer = await Payment.getByID(transferId, true);
                if (transfer.status === PaymentStatus.Succeeded) {
                    throw this.alreadyPaidError();
                }
                await prepare?.(transfer);
                await PaymentService.handlePaymentStatusUpdate({
                    payment: transfer,
                    organization,
                    status: PaymentStatus.Failed,
                });
            },
        });
    }

    /** Can be called again when it was interrupted */
    private static async restoreTransfer(proForma: ProFormaInvoice, organization: Organization) {
        const { paymentId } = proForma;
        if (!paymentId || !proForma.transferSuspendedAt) {
            return;
        }
        await QueueHandler.schedule({
            queue: 'payments',
            id: paymentId,
            handler: async () => {
                const transfer = await Payment.getByID(paymentId, true);
                if (transfer.status === PaymentStatus.Failed) {
                    await PaymentService.handlePaymentStatusUpdate({
                        payment: transfer,
                        organization,
                        status: PaymentStatus.Pending,
                    });
                }
                if (!transfer.invoiceId && proForma.invoiceId) {
                    transfer.invoiceId = proForma.invoiceId;
                    await transfer.save();
                }
                proForma.transferSuspendedAt = null;
                await proForma.save();
            },
        });
    }

    /**
     * Cancels the last online payment, so another payment can be started. Throws when that isn't possible. Returns the
     * updated pro forma invoice.
     */
    private static async stopOnlinePayment(proForma: ProFormaInvoice, organization: Organization) {
        if (!proForma.onlinePaymentId) {
            return proForma;
        }
        const payment = await PaymentService.pollStatus(
            proForma.onlinePaymentId,
            organization,
            true,
        );
        if (payment?.status === PaymentStatus.Succeeded) {
            throw this.alreadyPaidError();
        }
        if (payment && payment.status !== PaymentStatus.Failed) {
            throw new SimpleError({
                code: 'payment_pending',
                message: 'The last online payment is still pending',
                human: $t(
                    'Je vorige online betaling is nog bezig. Rond die af, of probeer het later opnieuw.',
                ),
            });
        }
        // The transfer is restored when the online payment failed
        return await ProFormaInvoice.getByID(proForma.id, true);
    }

    private static async addTransferToPdf(proForma: ProFormaInvoice) {
        try {
            await InvoicePdfService.generateProFormaPdf(proForma);
        } catch (error) {
            // The transfer details are also shown in the dashboard
            void reportException({
                error,
                boundary: 'backend.pro_forma_invoice.update_pdf',
                logger,
                body: 'Failed to add the transfer to the PDF of a pro forma invoice',
            });
        }
    }

    static async cancel(options: {
        proFormaId: string;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        await CreditPaymentService.runLocked(
            options.sellingOrganization,
            options.payingOrganization,
            async () => {
                let proForma = await this.getForPayer(options);
                if (proForma.invoiceId) {
                    throw this.alreadyConvertedError();
                }
                proForma = await this.stopOnlinePayment(proForma, options.sellingOrganization);
                const payment = await this.getTransfer(proForma, options.sellingOrganization);
                if (proForma.invoiceId) {
                    throw this.alreadyConvertedError();
                }
                if (payment) {
                    await this.failTransfer(payment.id, options.sellingOrganization);
                }
                proForma.canceledAt = new Date();
                await proForma.save();
            },
        );
    }

    private static async getForPayer({
        proFormaId,
        sellingOrganization,
        payingOrganization,
    }: {
        proFormaId: string;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        const proForma = await ProFormaInvoice.getByID(proFormaId);
        if (
            !proForma ||
            proForma.organizationId !== sellingOrganization.id ||
            proForma.payingOrganizationId !== payingOrganization.id ||
            proForma.canceledAt
        ) {
            throw this.notFoundError();
        }
        return proForma;
    }

    /** Throws when the transfer was canceled. Call stopOnlinePayment first. */
    private static async getTransfer(proForma: ProFormaInvoice, organization: Organization) {
        await this.adoptInvoice(proForma);
        await this.restoreTransfer(proForma, organization);
        const payment = proForma.paymentId ? await Payment.getByID(proForma.paymentId) : null;
        if (payment?.status === PaymentStatus.Failed) {
            throw this.notFoundError();
        }
        return payment ?? null;
    }

    private static alreadyPaidError() {
        return new SimpleError({
            code: 'already_paid',
            message: 'This pro forma invoice is already paid',
            human: $t('Dit is al betaald.'),
        });
    }

    private static notFoundError() {
        return new SimpleError({
            statusCode: 404,
            code: 'not_found',
            message: 'Pro forma invoice not found',
            human: $t('Deze pro forma factuur bestaat niet meer.'),
        });
    }

    private static alreadyConvertedError() {
        return new SimpleError({
            code: 'already_converted',
            message: 'This pro forma invoice has already been converted to an invoice',
            human: $t('Voor deze pro forma factuur is al een factuur gemaakt.'),
        });
    }

    private static validatePurchaseOrderNumber(value: string | null) {
        const trimmed = value?.trim() || null;
        if (trimmed && trimmed.length > 100) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Purchase order number is too long',
                human: $t('Dit bestelbonnummer is te lang.'),
                field: 'purchaseOrderNumber',
            });
        }
        return trimmed;
    }

    private static async createPayment({
        proForma,
        paymentMethod,
        mandate = null,
        redirectUrl = null,
        cancelUrl = null,
        user,
        sellingOrganization,
        payingOrganization,
    }: {
        proForma: ProFormaInvoice;
        paymentMethod: PaymentMethod;
        mandate?: PaymentMandate | null;
        redirectUrl?: URL | null;
        cancelUrl?: URL | null;
        user: User;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        const result = await PaymentService.createPayment({
            balanceItems: await this.getBalanceItems({
                proForma,
                sellingOrganization,
                payingOrganization,
            }),
            checkout: {
                paymentMethod,
                totalPrice: proForma.invoice.totalWithVAT,
                customer: proForma.invoice.customer,
                redirectUrl,
                cancelUrl,
            },
            user,
            organization: sellingOrganization,
            payingOrganization,
            serviceFeeType: 'system',
            // The customer gets the pro forma invoice or the invoice instead
            skipTransferEmail: true,
            // The purchase order mentions the company of the pro forma invoice, also when the settings change later
            hasTrustedCompany: true,
            createMandate: null,
            useMandate: mandate,
            paymentConfiguration: await OrganizationCheckoutService.getPaymentConfiguration(
                sellingOrganization,
                proForma.invoice.customer.company,
            ),
            privatePaymentConfiguration:
                sellingOrganization.privateMeta.registrationPaymentConfiguration,
        });

        if (!result) {
            throw new Error('Expected a payment for pro forma invoice ' + proForma.id);
        }
        return {
            payment: result.payment,
            paymentUrl: result.paymentUrl,
            paymentQRCode: result.paymentQRCode,
        };
    }

    /**
     * The same balance items and amounts as on the pro forma invoice. Throws when they are no longer open.
     */
    private static async getBalanceItems({
        proForma,
        sellingOrganization,
        payingOrganization,
    }: {
        proForma: ProFormaInvoice;
        sellingOrganization: Organization;
        payingOrganization: Organization;
    }) {
        const lines = this.getAmounts(proForma);

        await BalanceItemService.flushCaches(sellingOrganization.id);
        const models = await BalanceItem.getByIDs(...lines.map((line) => line.id));
        const balanceItems = new Map<BalanceItem, number>();

        for (const line of lines) {
            const { id, amount } = line;
            let model = models.find((item) => item.id === id);

            if (!model && line.isPurchase) {
                model = CreditService.createPurchase({
                    credits: proForma.credits,
                    description:
                        proForma.invoice.items.find((i) => i.balanceItemId === id)?.description ??
                        '',
                    sellingOrganization,
                    payingOrganization,
                    company: proForma.invoice.customer.company,
                });
                model.id = id;
                await model.save();
                balanceItems.set(model, amount);
                continue;
            }

            const isReceived =
                amount >= 0 ||
                proForma.credits === 0 ||
                (!!model && BalanceItemService.getReceivedDiscount(model) >= -amount);
            if (!model || !isReceived || !this.isOpen(line, model)) {
                throw new SimpleError({
                    code: 'balance_changed',
                    message: 'The balance items of the pro forma invoice are no longer open',
                    human: $t(
                        'De openstaande bedragen op deze pro forma factuur zijn ondertussen gewijzigd of betaald. Verwijder ze en vraag een nieuwe pro forma factuur aan.',
                    ),
                });
            }
            balanceItems.set(model, amount);
        }

        return balanceItems;
    }
}
