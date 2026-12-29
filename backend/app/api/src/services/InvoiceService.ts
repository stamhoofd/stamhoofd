import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { Email } from '@stamhoofd/email';
import {
    BalanceItem,
    Invoice,
    InvoicedBalanceItem,
    Organization,
    Payment,
} from '@stamhoofd/models';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import { sendCreditsCopy } from '../helpers/sendCreditsCopy.js';
import { InvoiceCounter } from '@stamhoofd/models/helpers/InvoiceCounter.js';
import type { Invoice as InvoiceStruct } from '@stamhoofd/structures';
import {
    BalanceItemType,
    EmailTemplateType,
    PaymentStatus,
    Recipient,
    Replacement,
    VATExcemptReason,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { ViesService } from '@stamhoofd/vies';
import { WebmasterReport } from '../helpers/WebmasterReport.js';
import { ApplicationFeeService } from './ApplicationFeeService.js';
import { BalanceItemService } from './BalanceItemService.js';
import { CreditService } from './CreditService.js';
import { CreditUsageService } from './CreditUsageService.js';
import { InvoicePdfService } from './InvoicePdfService.js';
import { InvoiceXMlService } from './InvoiceXMLService.js';
import { OrganizationAdminService } from './OrganizationAdminService.js';
import { VATService } from './VATService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class InvoiceService {
    /** Throws when no invoice can be created for the customer */
    static async validateCustomer({
        customer,
        seller,
        items,
    }: Pick<InvoiceStruct, 'customer' | 'seller' | 'items'>) {
        if (!customer.company) {
            return;
        }

        await ViesService.checkCompany(customer.company, null, {
            alwaysValidatePeppolId: true,
            // Reverse charged VAT needs a VAT number
            convertVATNumberToCompanyNumberWhenNotLiable: !this.isReverseCharged(items),
        });

        if (customer.company.isSameEntity(seller)) {
            throw new SimpleError({
                code: 'invalid_customer',
                message: 'Cannot self invoice',
                human: $t('%ZaI'),
                statusCode: 400,
            });
        }
    }

    /** Credits keep the VAT of their purchase, which says nothing about the customer now */
    private static isReverseCharged(items: InvoiceStruct['items']) {
        return VATService.isReverseCharged(
            items.filter((item) => item.type !== BalanceItemType.CreditUsage),
        );
    }

    /**
     * The purchase of a multi-purpose voucher isn't subject to VAT, so there is no invoice until it is used
     */
    private static isVoucherReceipt(struct: InvoiceStruct) {
        return (
            struct.items.length > 0 &&
            struct.items.every(
                (item) =>
                    item.type === BalanceItemType.CreditPurchase &&
                    item.VATExcempt === VATExcemptReason.MultiPurposeVoucher,
            )
        );
    }

    static async createFrom(
        organization: Organization,
        struct: InvoiceStruct,
        options?: { payments?: Payment[]; balanceItems?: BalanceItem[]; confirmed?: boolean },
    ) {
        if (struct.number) {
            throw new SimpleError({
                code: 'invalid_field',
                message:
                    'You cannot create new invoices with a fixed number. Numbers are auto-generated.',
                field: 'number',
            });
        }

        const model = new Invoice();
        model.customer = struct.customer;
        const isVoucherReceipt =
            this.isVoucherReceipt(struct) && (await CreditService.isSeller(organization.id));
        if (isVoucherReceipt) {
            struct.isReceipt = true;
        }
        model.isReceipt = struct.isReceipt;
        model.comments = struct.comments?.trim() || null;

        const isReverseCharged = this.isReverseCharged(struct.items);
        struct.updatePrices();
        if (!isReverseCharged) {
            struct.validateVATRates();
        }

        // A zero receipt marks payments that cancel each other out as booked. Its balance items cancelled
        // each other out completely: no goods or services moved, so the receipt has no items and lists the payments instead.
        // With items left, goods did move and a (zero) invoice is required, which is not supported yet.
        const isZeroReceipt =
            model.isReceipt && struct.totalWithVAT === 0 && struct.items.length === 0;

        // Credits that pay everything also give a total of zero, but the invoice still tells what was bought
        if (struct.totalWithVAT === 0 && !isZeroReceipt && !struct.hasCredits) {
            throw new SimpleError({
                code: 'invalid_invoiced_amount',
                message: 'Cannot invoice zero',
                human: struct.items.length === 0 ? $t('%ZrR') : $t('%ZrN'),
                statusCode: 400,
            });
        }

        if (isZeroReceipt && struct.payments.length === 0) {
            throw new SimpleError({
                code: 'missing_payments',
                message: 'Cannot create a zero receipt without payments',
                human: $t('%Zs6'),
            });
        }

        if (struct.items.length === 0 && !isZeroReceipt) {
            throw new SimpleError({
                code: 'missing_items',
                message: 'Cannot create invoice without items',
            });
        }

        if (model.isReceipt && !isZeroReceipt && !isVoucherReceipt) {
            await this.assertReceiptAllowed(struct);
        }

        await this.validateCustomer(struct);

        if (isReverseCharged) {
            // The check above can fill in the VAT number of a company number
            struct.validateVATRates();
        }

        if (struct.totalBalanceInvoicedAmount === 0 && !isZeroReceipt && !struct.hasCredits) {
            throw new SimpleError({
                code: 'invalid_invoiced_amount',
                message: 'Unexpected 0 totalBalanceInvoicedAmount',
                statusCode: 400,
            });
        }

        if (struct.totalWithVAT % 100 !== 0) {
            throw new SimpleError({
                code: 'invalid_price_decimals',
                message: 'Unexpected invoice total price with more than two decimals',
                statusCode: 500,
            });
        }

        model.seller = struct.seller;
        model.organizationId = organization.id;
        model.payingOrganizationId = struct.payingOrganizationId;

        model.payableRoundingAmount = struct.payableRoundingAmount;
        model.VATTotal = struct.VATTotal;
        model.VATTotalAmount = struct.VATTotalAmount;
        model.totalWithoutVAT = struct.totalWithoutVAT;
        model.totalWithVAT = struct.totalWithVAT;
        model.totalBalanceInvoicedAmount = struct.totalBalanceInvoicedAmount;

        model.ipAddress = struct.ipAddress;
        model.userAgent = struct.userAgent;

        model.stripeAccountId = struct.stripeAccountId;
        model.reference = struct.reference;

        // todo: permission checks
        // model.negativeInvoiceId = struct.negativeInvoiceId;

        if (Math.abs(model.payableRoundingAmount) > 10_00 + struct.creditsRoundingAmount) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'payableRoundingAmount cannot be more than 10 cent',
                human: $t('%1LG'),
                field: 'payableRoundingAmount',
            });
        }
        const payments =
            options?.payments ?? (await Payment.getByIDs(...struct.payments.map((p) => p.id)));

        if (payments.length !== struct.payments.length) {
            throw new SimpleError({
                statusCode: 404,
                code: 'not_found',
                message: 'Payment not found',
            });
        }

        for (const payment of payments) {
            if (payment.organizationId !== model.organizationId) {
                throw new SimpleError({
                    statusCode: 404,
                    code: 'not_found',
                    message: 'Payment not found',
                });
            }

            if (payment.invoiceId) {
                throw new SimpleError({
                    code: 'already_invoiced',
                    message: 'You cannot invoice a payment multiple times',
                });
            }

            if (payment.status === PaymentStatus.Failed) {
                throw new SimpleError({
                    code: 'failed_payment',
                    message: 'You cannot invoice failed payments',
                    human: $t('%1ZW'),
                });
            }
        }

        await CreditUsageService.validateInvoice(struct, payments);

        // Used credits refer to the balance item of their purchase, but don't invoice it again
        const balanceItemIds = Formatter.uniqueArray(
            struct.items
                .filter((i) => i.type !== BalanceItemType.CreditUsage)
                .map((i) => i.balanceItemId),
        );

        // Make sure priceInvoiced is up to date for these balances
        const affected = await BalanceItem.updateInvoiced(balanceItemIds);

        if (affected && options?.balanceItems) {
            // Force update
            options!.balanceItems = undefined;
        }

        const balanceItems =
            options?.balanceItems ?? (await BalanceItem.getByIDs(...balanceItemIds));
        await model.save();

        try {
            for (const item of struct.items) {
                if (item.quantity === 0) {
                    // should not be saved!
                    throw new SimpleError({
                        statusCode: 400,
                        code: 'zero_quantity',
                        message: 'Cannot invoice a quantity of zero',
                        human: $t('%1RZ'),
                    });
                }
            }

            // Validate per balance item: the same balance item can appear in multiple rows (e.g. a payment and its refund)
            for (const balanceItemId of balanceItemIds) {
                const balanceItem = balanceItems.find((b) => b.id === balanceItemId);
                if (!balanceItem || balanceItem.organizationId !== model.organizationId) {
                    throw new SimpleError({
                        statusCode: 404,
                        code: 'not_found',
                        message: 'Balance item not found',
                    });
                }

                const maximumInvoiceable = balanceItem.priceDue; // € - 10
                const alreadyInvoiced = balanceItem.priceInvoiced; // € 5
                const left = maximumInvoiceable - alreadyInvoiced; // € -15
                const goingToInvoice = struct.items
                    .filter(
                        (i) =>
                            i.balanceItemId === balanceItemId &&
                            i.type !== BalanceItemType.CreditUsage,
                    )
                    .reduce((sum, i) => sum + i.balanceInvoicedAmount, 0);

                // We do allow to credit something that was wrongfully invoiced (possible on wrong invoice details).
                // but only manually, not automatic.
                if (options?.confirmed) {
                    // Allowed
                } else {
                    if (left < 0) {
                        if (goingToInvoice > 0) {
                            // Item should be credited, yet we are trying to invoice it
                            throw new SimpleError({
                                code: 'cannot_invoice_balance_item',
                                message: 'Cannot invoice',
                                human: $t('%1RB', {
                                    'a-euro': Formatter.price(goingToInvoice),
                                    name: balanceItem.getStructure().itemTitle,
                                    'left-euro': Formatter.price(-left),
                                }),
                            });
                        }

                        if (goingToInvoice < left) {
                            // too much
                            throw new SimpleError({
                                code: 'cannot_invoice_balance_item',
                                message: 'Cannot invoice',
                                human: $t('%1Tm', {
                                    'a-euro': Formatter.price(-goingToInvoice),
                                    name: balanceItem.getStructure().itemTitle,
                                    'left-euro': Formatter.price(-left),
                                }),
                            });
                        }
                    }

                    if (left === 0) {
                        if (goingToInvoice < 0) {
                            throw new SimpleError({
                                code: 'cannot_invoice_balance_item',
                                message: 'Cannot invoice',
                                human: $t('%1R7', {
                                    'a-euro': Formatter.price(-goingToInvoice),
                                    name: balanceItem.getStructure().itemTitle,
                                }),
                            });
                        } else if (goingToInvoice > 0) {
                            throw new SimpleError({
                                code: 'cannot_invoice_balance_item',
                                message: 'Cannot invoice',
                                human: $t('%1QE', {
                                    'a-euro': Formatter.price(-goingToInvoice),
                                    name: balanceItem.getStructure().itemTitle,
                                }),
                            });
                        }
                    }

                    if (left > 0) {
                        if (goingToInvoice < 0) {
                            throw new SimpleError({
                                code: 'cannot_invoice_balance_item',
                                message: 'Cannot invoice',
                                human: $t('%1RA', {
                                    'a-euro': Formatter.price(-goingToInvoice),
                                    name: balanceItem.getStructure().itemTitle,
                                    'left-euro': Formatter.price(left),
                                }),
                            });
                        } else if (goingToInvoice > left) {
                            throw new SimpleError({
                                code: 'cannot_invoice_balance_item',
                                message: 'Cannot invoice',
                                human: $t('%1TS', {
                                    'a-euro': Formatter.price(-goingToInvoice),
                                    name: balanceItem.getStructure().itemTitle,
                                    'left-euro': Formatter.price(left),
                                }),
                            });
                        }
                    }
                }
            }

            // Create balances
            for (const item of struct.items) {
                const invoiced = new InvoicedBalanceItem();
                invoiced.invoiceId = model.id;
                invoiced.organizationId = model.organizationId;
                invoiced.balanceItemId = item.balanceItemId;

                invoiced.VATExcempt = item.VATExcempt;
                invoiced.VATPercentage = item.VATPercentage;
                invoiced.VATIncluded = item.VATIncluded;

                invoiced.unitPrice = item.unitPrice;
                invoiced.quantity = item.quantity;

                invoiced.balanceInvoicedAmount = item.balanceInvoicedAmount;

                invoiced.totalWithoutVAT = item.totalWithoutVAT;

                invoiced.name =
                    item.name || balanceItems.find((b) => b.id === item.balanceItemId)!.name;
                invoiced.description = item.description;
                invoiced.type = item.type;
                invoiced.relations = new Map(item.relations);
                invoiced.startDate = item.startDate;
                invoiced.endDate = item.endDate;

                await invoiced.save();
            }

            // Link payments
            for (const payment of payments) {
                payment.invoiceId = model.id;
                await payment.save();
            }

            // Finalize invoice by generating a number
            await InvoiceCounter.assignNextNumber(model, organization.privateMeta.invoiceSettings);

            // Update invoiced cache
            await BalanceItemService.updateInvoiced(balanceItemIds);

            // Create PDF
            await InvoicePdfService.generatePdf(model);

            // Receipts are not invoices: no XML, no PEPPOL and no (invoice) email
            if (!model.isReceipt) {
                await InvoiceXMlService.generateXml(model);

                if (!(await this.forwardInvoice(model, organization))) {
                    await this.sendCustomerEmail(model, organization);
                }
            }
        } catch (e) {
            try {
                await model.delete();
                await BalanceItemService.updateInvoiced(balanceItemIds);
            } catch (ee) {
                void reportException({
                    error: ee,
                    boundary: 'backend.invoice.cleanup',
                    logger,
                    body: 'Error while trying to delete invoice because of fail save',
                });
            }
            throw e;
        }

        await this.sendCopy(model, struct.items);

        try {
            // The deduction charges of application fees billed by these payments now link to a
            // numbered invoice. Only after the try/catch: a stamping error must never delete an
            // invoice that was already sent
            await ApplicationFeeService.setProviderInvoiceIdsForSettlementCharges(payments, model);
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.invoice.stamp_charges',
                logger,
                body: 'Failed to stamp application fee charges for invoice',
            });
            WebmasterReport.report(
                'Factuurnummer op applicatiekosten zetten mislukt voor factuur ' +
                    (model.number ?? model.id) +
                    ' (de factuur zelf is wel verstuurd)',
                e,
            );
        }

        return model;
    }

    /**
     * Receipts can only be created for customers that are not a registered company (no company or VAT number)
     */
    private static async assertReceiptAllowed(struct: InvoiceStruct) {
        const error = new SimpleError({
            code: 'receipt_not_allowed',
            message:
                'Receipts cannot be created for a customer with a company number or VAT number',
            human: $t('%ZqE'),
            field: 'customer',
        });

        if (
            struct.customer.company &&
            (struct.customer.company.companyNumber || struct.customer.company.VATNumber)
        ) {
            throw error;
        }

        if (struct.payingOrganizationId) {
            const payingOrganization = await Organization.getByID(struct.payingOrganizationId);
            if (
                payingOrganization &&
                payingOrganization.meta.companies.some((c) => c.companyNumber || c.VATNumber)
            ) {
                throw error;
            }
        }
    }

    private static async sendCopy(invoice: Invoice, items: { type: BalanceItemType }[]) {
        const isRefund = invoice.totalWithVAT < 0;
        await sendCreditsCopy({
            organizationId: invoice.organizationId,
            title: invoice.isReceipt
                ? isRefund
                    ? 'Terugbetalingsbewijs'
                    : 'Aankoopbewijs'
                : isRefund
                  ? 'Creditnota'
                  : 'Factuur',
            number: invoice.number ?? '',
            customer: invoice.customer,
            items,
            price: invoice.totalWithVAT,
            reference: invoice.reference,
            pdf: invoice.pdf,
            filename: invoice.generateCustomerFilename('pdf'),
        });
    }

    static async retryInvoiceGenerationAndSending(model: Invoice) {
        const hadPdf = !!model.pdf;
        if (!model.pdf) {
            // Create PDF
            await InvoicePdfService.generatePdf(model);
            const { invoicedBalanceItems } = await Invoice.loadBalanceItems([model]);
            await this.sendCopy(model, invoicedBalanceItems);
        }

        if (model.isReceipt) {
            return;
        }

        if (!model.xml) {
            await InvoiceXMlService.generateXml(model);
        }

        const organization = await Organization.getByID(model.organizationId);
        if (!organization) {
            void reportException({
                error: new Error('Organization missing for invoice'),
                boundary: 'backend.invoice.missing_organization',
                logger,
                body: 'Missing organization for invoice',
            });
            return;
        }

        if (!(await this.forwardInvoice(model, organization)) && !model.didSendPeppol && !hadPdf) {
            await this.sendCustomerEmail(model, organization);
        }
    }

    /**
     * Permanently delete an invoice.
     *
     * Deleting the invoice cascades on the database level:
     * - the linked InvoicedBalanceItems are deleted (ON DELETE CASCADE)
     * - payments linked to this invoice have their invoiceId reset (ON DELETE SET NULL), so they can be invoiced again
     * - other invoices referencing this one via negativeInvoiceId have it reset (ON DELETE SET NULL)
     *
     * After deletion the invoiced cache of the affected balance items is recalculated.
     */
    static async delete(invoice: Invoice) {
        // Collect the affected balance items and payments before deleting, because the invoiced
        // balance items are cascade deleted and the payments' invoiceId is reset
        const { invoicedBalanceItems } = await Invoice.loadBalanceItems([invoice]);
        const balanceItemIds = Formatter.uniqueArray(
            invoicedBalanceItems.map((i) => i.balanceItemId),
        );
        const payments = await Payment.select().where('invoiceId', invoice.id).fetch();

        await invoice.delete();

        // Recalculate the invoiced amount cache of the balance items that were invoiced by this invoice.
        await BalanceItemService.updateInvoiced(balanceItemIds);

        // The invoice number stamped on application fee deduction charges no longer exists
        await ApplicationFeeService.setProviderInvoiceIdsForSettlementCharges(payments, null);
    }

    private static shouldForwardInvoice(invoice: Invoice, organization: Organization) {
        if (invoice.isReceipt || invoice.didSendPeppol) {
            return {
                value: false,
            };
        }

        if (!invoice.customer.company?.peppolEndpointId) {
            return {
                value: false,
                reason: 'No customer peppol endpoint id found for this invoice',
            };
        }

        // Legally sending an invoice via PEPPOL is not always required.
        // Logic: send if required or a custom peppol endpoint id is set
        if (organization.privateMeta.invoiceSettings.forwardOnlyVAT) {
            if (!invoice.customer.company?.customPeppolEndpointId) {
                if (
                    !invoice.customer?.company?.VATNumber ||
                    !invoice.customer?.company?.VATNumber.startsWith('BE')
                ) {
                    return {
                        value: false,
                        reason:
                            'Skipping PEPPOL for invoice ' +
                            invoice.id +
                            ', recipient no Belgian VAT number and no custom peppol endpoint id set',
                    };
                }
            }
        }

        return {
            value: true,
        };
    }

    /**
     * This is used for PEPPOL.
     * Invoice is forwarded to an external invoicing tool which will send it via PEPPOL.
     */
    static async forwardInvoice(invoice: Invoice, organization: Organization) {
        const { value, reason } = this.shouldForwardInvoice(invoice, organization);

        if (!value) {
            if (reason) {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Skipped sending PEPPOL',
                });
            }
            return;
        }

        if (!organization.privateMeta.invoiceSettings.forwardEmailHandlers.length) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'PEPPOL email handlers NOT CONFIGURED',
            });
            return;
        }

        const xml = await invoice.xml?.withSignedUrl();

        if (!xml) {
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Could not send PEPPOL for invoice , xml not set',
            });
            return;
        }

        // Send the e-mail
        Email.send({
            // From address is fixed for sender validation
            from: Email.getWebmasterFromEmail(),
            to: organization.privateMeta.invoiceSettings.forwardEmailHandlers.map((d) => {
                return {
                    email: d,
                };
            }),
            subject: $t('%1Zw') + ' ' + invoice.number,
            text: $t('%1X5'),
            attachments: [
                {
                    filename: invoice.generateCustomerFilename('xml'),
                    href: xml.getPublicPath(),
                    contentType: 'application/xml',
                },
            ],
        });

        invoice.didSendPeppol = true;
        await invoice.save();
        return true;
    }

    static async sendCustomerEmail(invoice: Invoice, organization: Organization) {
        let email =
            (invoice.customer.email || invoice.customer.company?.administrationEmail) ?? undefined;
        let bcc = invoice.customer.company?.administrationEmail;

        if (!email && invoice.payingOrganizationId) {
            const payingOrganization = await Organization.getByID(invoice.payingOrganizationId);
            if (payingOrganization) {
                email =
                    (await OrganizationAdminService.getInvoicingToEmail(payingOrganization)) ??
                    undefined;
            }
        }

        if (bcc === email) {
            bcc = undefined;
        }

        if (!email) {
            logger.emit({
                severityNumber: SeverityNumber.DEBUG,
                body: 'Skipped sending invoice email: recipient address missing',
            });
            return;
        }

        const payments = await Payment.select().where('invoiceId', invoice.id).fetch();
        const isPaid = payments.every((p) => p.status === PaymentStatus.Succeeded);

        const pdf = await invoice.pdf?.withSignedUrl();
        const xml = await invoice.xml?.withSignedUrl();

        const recipients = [
            Recipient.create({
                email,
                replacements: [
                    Replacement.create({
                        token: 'invoiceNumber',
                        value: invoice.number ?? '',
                    }),
                    Replacement.create({
                        token: 'totalPrice',
                        value: Formatter.price(Math.abs(invoice.totalWithVAT)),
                    }),
                ],
            }),
        ];

        if (bcc) {
            recipients.push(
                Recipient.create({
                    email: bcc,
                    replacements: [
                        Replacement.create({
                            token: 'invoiceNumber',
                            value: invoice.number ?? '',
                        }),
                        Replacement.create({
                            token: 'totalPrice',
                            value: Formatter.price(Math.abs(invoice.totalWithVAT)),
                        }),
                    ],
                }),
            );
        }

        await sendEmailTemplate(organization, {
            recipients: [
                Recipient.create({
                    email,
                    replacements: [
                        Replacement.create({
                            token: 'invoiceNumber',
                            value: invoice.number ?? '',
                        }),
                        Replacement.create({
                            token: 'totalPrice',
                            value: Formatter.price(Math.abs(invoice.totalWithVAT)),
                        }),
                    ],
                }),
            ],
            template: {
                type: isPaid
                    ? invoice.totalWithVAT >= 0
                        ? EmailTemplateType.InvoicePaid
                        : EmailTemplateType.CreditNotePaid
                    : invoice.totalWithVAT >= 0
                      ? EmailTemplateType.InvoiceUnpaid
                      : EmailTemplateType.CreditNoteUnpaid,
            },
            type: 'transactional',
            attachments: [
                ...(pdf
                    ? [
                          {
                              filename: invoice.generateCustomerFilename('pdf'),
                              href: pdf.getPublicPath(),
                              contentType: 'application/pdf',
                          },
                      ]
                    : []),
                ...(xml
                    ? [
                          {
                              filename: invoice.generateCustomerFilename('xml'),
                              href: xml.getPublicPath(),
                              contentType: 'application/xml',
                          },
                      ]
                    : []),
            ],
        });
    }
}
