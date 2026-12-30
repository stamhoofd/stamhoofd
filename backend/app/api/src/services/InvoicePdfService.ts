import { logs, SeverityNumber, trace } from '@opentelemetry/api';
import { instrument, withSpan } from '@stamhoofd/common-opentelemetry-decorators';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { reportException, shouldReportError, SimpleError } from '@stamhoofd/common-errors';
import { signInternal } from '@stamhoofd/backend-env';
import type { Invoice } from '@stamhoofd/models';
import type { ProFormaInvoice } from '@stamhoofd/models/models/ProFormaInvoice.js';
import { Image, InvoicedBalanceItem, Organization, Payment, Platform } from '@stamhoofd/models';
import { render } from '@stamhoofd/models/helpers/Handlebars.js';
import { putObject } from '@stamhoofd/node-s3';
import type { Address } from '@stamhoofd/structures';
import {
    BalanceItemType,
    CountryHelper,
    File,
    getVATExcemptInvoiceNote,
    getVATExcemptReasonName,
    InvoicedBalanceItem as InvoicedBalanceItemStruct,
    InvoiceStruct,
    OrganizationType,
    PaymentMethod,
    PaymentMethodHelper,
    PaymentStatus,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import fs from 'fs/promises';
import { v4 as uuidv4 } from 'uuid';
import { rendererPostUrl, requestRenderedPdf } from './RendererClient.js';
import { InvoicePaymentHelper } from '../helpers/InvoicePaymentHelper.js';
import { UploadedFileService } from './UploadedFileService.js';

const tracer = trace.getTracer('@stamhoofd/backend');
const logger = logs.getLogger('@stamhoofd/backend');

export class InvoicePdfService {
    static async generateHtml(invoice: Invoice) {
        const payments = await Payment.select()
            .where('invoiceId', invoice.id)
            .orderBy('createdAt')
            .fetch();

        const invoicedItems = InvoicedBalanceItemStruct.sort(
            await InvoicedBalanceItem.select().where('invoiceId', invoice.id).fetch(),
        );

        return await this.renderHtml({ invoice, invoicedItems, payments });
    }

    static async generateProFormaHtml(proForma: ProFormaInvoice) {
        const payment = proForma.transferPaymentId
            ? await Payment.getByID(proForma.transferPaymentId)
            : null;

        return await this.renderHtml({
            invoice: Object.assign(InvoiceStruct.create(proForma.invoice), {
                number: proForma.number,
                invoicedAt: proForma.createdAt,
            }),
            invoicedItems: proForma.invoice.items,
            payments: payment ? [payment] : [],
            isProForma: true,
        });
    }

    private static async renderHtml({
        invoice,
        invoicedItems,
        payments,
        isProForma = false,
    }: {
        invoice: Invoice | InvoiceStruct;
        invoicedItems: (InvoicedBalanceItem | InvoicedBalanceItemStruct)[];
        payments: Payment[];
        isProForma?: boolean;
    }) {
        const organization = await Organization.getByID(invoice.organizationId, true);
        const platform = await Platform.getShared();
        // Credits are lines on the invoice, so the other payments tell how the total is paid
        const otherPayments = InvoicePaymentHelper.withoutCredits(payments);
        const payment = InvoicePaymentHelper.getMainPayment(otherPayments) ?? payments[0] ?? null;
        const purchaseOrderNote = isProForma
            ? await this.getPurchaseOrderNote(invoice.payingOrganizationId)
            : null;

        // Without items no goods or services moved: list the payments that cancel each other out instead
        const showPayments = invoicedItems.length === 0;

        const seller = invoice.seller;
        const customer = invoice.customer;
        const company = customer.company;

        const formatAddress = (address: Address | null, includeCountry = false): string => {
            if (!address) {
                return '';
            }
            const arr = [
                `${address.street} ${address.number}, ${address.postalCode} ${address.city}`,
            ];
            if (includeCountry) {
                arr.push(CountryHelper.getName(address.country));
            }
            return arr.join('\n');
        };

        const totalPrice = invoice.totalWithVAT;
        const isReceipt = invoice.isReceipt && totalPrice >= 0;
        const isRefundReceipt = invoice.isReceipt && totalPrice < 0;
        const isCreditNote = !invoice.isReceipt && totalPrice < 0;

        const date = invoice.invoicedAt ?? invoice.createdAt;
        const isPaid = payment?.status === PaymentStatus.Succeeded;
        const dueDate = isPaid
            ? date
            : (invoice.dueAt ?? new Date(date.getTime() + 30 * 24 * 60 * 60 * 1000));

        const VATTotal = invoice.VATTotal.map((subtotal) => ({
            VATPercentage: subtotal.VATPercentage,
            percentageLabel: Formatter.percentage(subtotal.VATPercentage * 100),
            taxablePrice: subtotal.taxablePrice,
            VAT: subtotal.VAT,
            VATExcempt: subtotal.VATExcempt,
            VATExcemptName: subtotal.VATExcempt
                ? getVATExcemptReasonName(subtotal.VATExcempt)
                : null,
        }));

        const hasMultipleVATRates = VATTotal.length > 1;
        const firstVATSubtotal = invoice.VATTotal[0] ?? null;
        const singleVATRateLabel =
            !hasMultipleVATRates && firstVATSubtotal
                ? Formatter.percentage(firstVATSubtotal.VATPercentage * 100)
                : '';

        let vatExcemptNote: string | null = null;
        if (!hasMultipleVATRates && firstVATSubtotal) {
            if (firstVATSubtotal.VATExcempt) {
                vatExcemptNote = getVATExcemptInvoiceNote(firstVATSubtotal.VATExcempt);
            } else if (firstVATSubtotal.VATPercentage === 0) {
                vatExcemptNote = $t('%1Q3');
            }
        }

        // A Belgian VAT number contains the company number. In other countries they differ (e.g. KVK in the Netherlands)
        const showCompanyNumber =
            !!company?.companyNumber &&
            (!company.VATNumber || company.address?.country !== Country.Belgium);

        const showDueDate =
            !!invoice.number && totalPrice >= 0 && !invoice.isReceipt && !isProForma;
        const hasRoundingAmount = invoice.payableRoundingAmount !== 0;

        const isDeducted =
            otherPayments.length > 0 &&
            otherPayments.every(
                (p) =>
                    p.method === PaymentMethod.AccountDeductions &&
                    p.status === PaymentStatus.Succeeded,
            );

        // With one line, or only deductions from the Stripe balance, a sentence without an amount is enough
        const allPaymentLines =
            !showPayments && !isDeducted && totalPrice >= 0
                ? InvoicePaymentHelper.getLines(otherPayments, organization)
                : [];
        const paymentLines = allPaymentLines.length > 1 ? allPaymentLines : [];
        const hasPaymentLines = paymentLines.length > 0;

        const showPaidMessage =
            !showPayments &&
            !hasPaymentLines &&
            !isDeducted &&
            !!payment &&
            payment.method !== null &&
            payment.status === PaymentStatus.Succeeded &&
            totalPrice >= 0;
        const showTransferMessage =
            !showPayments &&
            !hasPaymentLines &&
            !!payment &&
            payment.method === PaymentMethod.Transfer &&
            payment.status !== PaymentStatus.Succeeded &&
            totalPrice >= 0;
        const showDirectDebitMessage =
            !showPayments &&
            !hasPaymentLines &&
            !!payment &&
            payment.method === PaymentMethod.DirectDebit &&
            payment.status !== PaymentStatus.Succeeded &&
            totalPrice >= 0;
        const showStripeMessage =
            !showPayments &&
            (isDeducted || (!payment && !!invoice.stripeAccountId)) &&
            totalPrice >= 0;

        const customerName =
            customer.firstName && customer.lastName
                ? `${customer.firstName} ${customer.lastName}`
                : (customer.firstName ?? customer.lastName ?? '');

        const context = {
            // TODO: replace with hosted asset URLs
            logoUrl: organization.meta.horizontalLogo?.getPathForSize(400, undefined),
            firstPageBackgroundUrl:
                organization.privateMeta.invoiceSettings.background?.getPublicPath(),
            otherPageBackgroundUrl:
                organization.privateMeta.invoiceSettings.secondBackground?.getPublicPath() ??
                organization.privateMeta.invoiceSettings.background?.getPublicPath(),
            fontSemiBoldUrl: '',
            fontMediumUrl: '',
            colors: {
                primary: organization.meta.color ?? platform.config.color ?? '#0053ff',
            },

            sender: {
                name: seller.fullName,
                address: formatAddress(seller.address, false),
                vatNumber: seller.VATNumber ?? '',
                bankAccount:
                    InvoicePaymentHelper.getTransferSettings(payment, organization).iban ?? '',
            },

            invoice: {
                id: invoice.id,
                number: invoice.number,
                comments: invoice.comments,
                reference: invoice.reference,
                meta: {
                    date,
                    items: invoicedItems.map((item) => ({
                        amount: item.quantity / 1_00_00,
                        name: item.name,
                        description: item.description,
                        unitPriceExclVAT: item.unitPrice,
                        priceExclVAT: item.totalWithoutVAT,
                        percentageLabel: Formatter.percentage(item.VATPercentage * 100),
                    })),
                    priceWithoutVAT: invoice.totalWithoutVAT,
                    VAT: invoice.VATTotalAmount,
                    VATTotal,
                    hasMultipleVATRates,
                    singleVATRateLabel,
                    vatExcemptNote,
                    payableRoundingAmount: invoice.payableRoundingAmount,
                    totalPrice,
                },
                customer: {
                    name: customer.dynamicName,
                    contactName: !!customer.company && !!customer.name ? customer.name : null,
                    address: company?.address
                        ? formatAddress(
                              company.address ?? null,
                              seller.address?.country !== company.address.country,
                          )
                        : null,
                    companyNumber: company?.companyNumber ?? '',
                    VATNumber:
                        showCompanyNumber && company.VATNumber
                            ? $t('%1JE') + ': ' + company.VATNumber
                            : (company?.VATNumber ?? ''),
                },
            },

            payment: payment
                ? {
                      methodName: payment.method ? PaymentMethodHelper.getName(payment.method) : '',
                      transferDescription: payment.transferDescription ?? '',
                  }
                : null,

            showPayments,
            payments: showPayments
                ? payments.map((p) => ({
                      date: p.paidAt ?? p.createdAt,
                      methodName: p.method ? PaymentMethodHelper.getName(p.method) : '',
                      transferDescription: p.transferDescription ?? '',
                      price: p.price,
                  }))
                : [],

            isCreditNote,
            isReceipt,
            isRefundReceipt,
            proForma: isProForma
                ? {
                      title: $t('Pro forma factuur'),
                      note: showTransferMessage
                          ? $t(
                                'Dit is geen factuur. Betaal met de gegevens hieronder, dan ontvang je de factuur na je betaling.',
                            )
                          : $t(
                                'Dit is geen factuur. Open deze pro forma in Stamhoofd om te betalen of om eerst een factuur te krijgen.',
                            ),
                      purchaseOrderNote,
                      creditsNote: invoicedItems.some(
                          (item) => item.type === BalanceItemType.CreditPurchase,
                      )
                          ? $t('Credits betalen we niet terug.')
                          : null,
                  }
                : null,
            purchaseOrderLabel: $t('Bestelbon'),
            paymentLines,
            showDueDate,
            dueDate,
            showCompanyNumber,
            hasRoundingAmount,
            // With one VAT rate, the note is below the VAT
            vatExcemptNotes: hasMultipleVATRates
                ? invoice.VATTotal.flatMap((subtotal) =>
                      subtotal.VATExcempt ? [getVATExcemptInvoiceNote(subtotal.VATExcempt)] : [],
                  )
                : [],
            showPaidMessage,
            showTransferMessage,
            showDirectDebitMessage,
            showStripeMessage,
        };

        const file = await fs.readFile(import.meta.dirname + '/data/invoice.hbs.html', 'utf-8');
        const renderedHtml = await render(file, context);
        return renderedHtml;
    }

    private static async getPurchaseOrderNote(payingOrganizationId: string | null) {
        const payingOrganization = payingOrganizationId
            ? await Organization.getByID(payingOrganizationId)
            : null;
        return payingOrganization?.meta.type === OrganizationType.School
            ? $t(
                  'Maak je een bestelbon? Vermeld dan het nummer van deze pro forma en bezorg het bestelbonnummer aan de beheerder van Stamhoofd in je school. Die vult het aan via Meer, Boekhouding en Facturen en betaalinstellingen. Het nummer komt dan op de factuur.',
              )
            : $t(
                  'Maak je een bestelbon? Vermeld dan het nummer van deze pro forma en bezorg het bestelbonnummer aan de beheerder van Stamhoofd in je organisatie. Die vult het aan via Meer, Boekhouding en Facturen en betaalinstellingen. Het nummer komt dan op de factuur.',
              );
    }

    @instrument('invoice.upload', { tracer })
    static async uploadPdf(
        { name, organizationId }: { name: string; organizationId: string },
        fileContent: Buffer,
    ) {
        const fileId = uuidv4();

        let prefix = STAMHOOFD.SPACES_PREFIX ?? '';
        if (prefix.length > 0) {
            prefix += '/';
        }

        const envPrefix = STAMHOOFD.environment !== 'production' ? STAMHOOFD.environment : null;

        if (envPrefix && envPrefix !== (STAMHOOFD.SPACES_PREFIX ?? '')) {
            prefix += envPrefix + '/';
        }

        const key = prefix + 'invoices/' + fileId + '.pdf';

        const fileStruct = new File({
            id: fileId,
            server: 'https://' + STAMHOOFD.SPACES_BUCKET + '.' + STAMHOOFD.SPACES_ENDPOINT,
            path: key,
            size: fileContent.byteLength,
            name,
            isPrivate: true,
            contentType: 'application/pdf',
        });

        const cmd = new PutObjectCommand({
            Bucket: STAMHOOFD.SPACES_BUCKET,
            Key: key,
            Body: fileContent,
            ContentType: 'application/pdf',
            ACL: 'private',
        });
        await putObject(Image.getS3Client(), cmd);

        // Sign the structure so it is accessible
        if (!(await fileStruct.sign())) {
            throw new SimpleError({
                code: 'failed_to_sign',
                message: 'Failed to sign file',
                human: $t('%B6'),
                statusCode: 500,
            });
        }

        await UploadedFileService.register(fileStruct, {
            organizationId,
            userId: null,
        });

        return fileStruct;
    }

    static async downloadPdf(invoice: Invoice) {
        if (!invoice.pdf) {
            return null;
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000);

        try {
            const c = (await invoice.pdf.withSignedUrl())?.getPublicPath();
            if (!c) {
                return null;
            }
            // Issue with system trusted CA in development
            const result = await fetch(c, {
                method: 'GET',
                signal: controller.signal,
            });
            if (result.status === 200) {
                return Buffer.from(await result.arrayBuffer());
            } else {
                // todo
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                throw new Error('Request timed out after 10s', { cause: err });
            }
            void reportException({
                error: err,
                boundary: 'backend.invoice.download_pdf',
                logger,
                body: 'Failed to download invoice PDF',
            });
        } finally {
            clearTimeout(timeout);
        }
    }

    static async generatePdf(invoice: Invoice) {
        invoice.pdf = await this.renderPdf({
            html: await this.generateHtml(invoice),
            cacheId: 'invoice-' + invoice.id,
            timestamp: invoice.updatedAt,
            name: invoice.number ?? invoice.id,
            organizationId: invoice.organizationId,
        });
        await withSpan('invoice.persist', () => invoice.save(), { tracer });
    }

    static async generateProFormaPdf(proForma: ProFormaInvoice) {
        proForma.pdf = await this.renderPdf({
            html: await this.generateProFormaHtml(proForma),
            cacheId: 'pro-forma-invoice-' + proForma.id,
            timestamp: proForma.updatedAt,
            name: proForma.number,
            organizationId: proForma.organizationId,
        });
        await proForma.save();
    }

    private static async renderPdf({
        html,
        cacheId,
        timestamp,
        name,
        organizationId,
    }: {
        html: string | null;
        cacheId: string;
        timestamp: Date;
        name: string;
        organizationId: string;
    }): Promise<File> {
        if (!html) {
            throw new Error('Failed to render ' + cacheId);
        }
        const form = new FormData();

        // File field

        // Sign fields
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'html length',
            attributes: { htmlCount: html.length },
        });
        form.append('html', new Blob([html], { type: 'text/html' }));
        form.append('cacheId', cacheId);
        // Bind the renderer grant to this invoice version and the exact uploaded HTML;
        // the operation prefix prevents using it as a PDF cache-read grant.
        const expires = String(Date.now() + 60000);
        form.append('expires', expires);
        const grant = signInternal(
            'html-to-pdf',
            cacheId,
            timestamp.getTime().toString(),
            expires,
            html,
        );
        form.append('signature', grant);
        form.append('timestamp', timestamp.getTime().toString());

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30_000);

        try {
            if (STAMHOOFD.environment === 'test') {
                return new File({
                    id: uuidv4(),
                    server: 'https://' + STAMHOOFD.SPACES_BUCKET + '.' + STAMHOOFD.SPACES_ENDPOINT,
                    path: 'test.pdf',
                    size: 0,
                    name,
                    isPrivate: false,
                    contentType: 'application/pdf',
                });
            }

            const url = rendererPostUrl(STAMHOOFD);
            const buffer = await requestRenderedPdf(url, form, controller.signal);
            return await this.uploadPdf({ name, organizationId }, buffer);
        } catch (err) {
            const aborted = err instanceof DOMException && err.name === 'AbortError';
            const unexpected = !aborted && shouldReportError(err);
            if (!unexpected) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Failed to generate invoice PDF',
                });
            } else {
                void reportException({
                    error: err,
                    boundary: 'backend.invoice.generate_pdf',
                    logger,
                    body: 'Failed to generate invoice PDF',
                });
            }

            if (aborted) {
                throw new SimpleError({
                    code: 'pdf_creation_timeout',
                    message: 'Failed to generate invoice PDF: timeout',
                    human: $t('%ZgV'),
                });
            }
            throw new SimpleError({
                code: 'pdf_creation_failed',
                message: 'Failed to generate invoice PDF',
                human: $t('%ZgV'),
            });
        } finally {
            clearTimeout(timeout);
        }
    }
}
