import { logs, SeverityNumber } from '@opentelemetry/api';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import type { Invoice } from '@stamhoofd/models';
import { Image, InvoicedBalanceItem, Organization, Payment } from '@stamhoofd/models';
import { putObject } from '@stamhoofd/node-s3';
import {
    BalanceItemType,
    File,
    getPeppolCategoryCode,
    getVATExcemptInvoiceNote,
    getVATExcemptPeppolExemptionReasonCode,
    InvoicedBalanceItem as InvoicedBalanceItemStruct,
    PaymentMethod,
    PaymentStatus,
    VATExcemptReason,
} from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter, STMath } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { InvoicePaymentHelper } from '../helpers/InvoicePaymentHelper.js';
import { InvoicePdfService } from './InvoicePdfService.js';
import { OrganizationAdminService } from './OrganizationAdminService.js';
import { UploadedFileService } from './UploadedFileService.js';
import { CreditUsageService } from './CreditUsageService.js';
import { VATService } from './VATService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export class InvoiceXMlService {
    static async buildXml(invoice: Invoice) {
        if (!invoice.number || !invoice.invoicedAt) {
            throw new Error('Cannot generate UBL for invoice without number');
        }

        if (!invoice.pdf) {
            throw new Error('Cannot generate UBL for invoice without pdf');
        }

        if (invoice.isReceipt) {
            throw new Error('Cannot generate UBL for a receipt');
        }

        const company = invoice.customer.company;

        if (!company || !company.address) {
            throw new Error('Cannot generate UBL for invoice without company');
        }

        const seller = invoice.seller;
        if (!seller.address) {
            throw new Error('Missing seller address');
        }

        const sellerPeppolEndpointId = seller.peppolEndpointId;
        const sellerPeppolCompanyId = seller.peppolCompanyId;

        const customerPeppolEndpointId = company.peppolEndpointId;
        const customerPeppolCompanyId = company.peppolCompanyId;

        if (!sellerPeppolEndpointId || !sellerPeppolCompanyId) {
            throw new Error('Missing seller peppol id');
        }

        if (!customerPeppolEndpointId || !customerPeppolCompanyId) {
            throw new Error('Missing customer peppol id');
        }

        const companyNumberOrVAT = company.VATNumber ?? company.companyNumber;
        if (!companyNumberOrVAT) {
            throw new Error('Cannot generate UBL for invoice without VAT or company number');
        }

        if (company.address.country !== Country.Belgium) {
            throw new Error('Cannot generate UBL for invoice outside belgium');
        }
        const companyNumber = (
            company.VATNumber ? company.VATNumber.substring(2) : companyNumberOrVAT
        ).replace(/\D+/g, '');

        // Credits are lines on the invoice, so the other payments tell how the total is paid
        const payments = InvoicePaymentHelper.withoutCredits(
            await Payment.select().where('invoiceId', invoice.id).orderBy('createdAt').fetch(),
        );
        const succeeded = payments.filter((p) => p.status === PaymentStatus.Succeeded);
        const payment = InvoicePaymentHelper.getMainPayment(payments);
        const paidPrice =
            succeeded.length === payments.length
                ? invoice.totalWithVAT
                : succeeded.reduce((sum, p) => sum + p.price, 0);
        const unpaidPrice = invoice.totalWithVAT - paidPrice;

        const pdfBuffer = await InvoicePdfService.downloadPdf(invoice);
        if (!pdfBuffer) {
            throw new Error('Pdf unavailable');
        }

        const type = invoice.totalWithVAT < 0 ? 'CreditNote' : 'Invoice';
        const multiplyAmounts = invoice.totalWithVAT < 0 ? -1 : 1;

        let customerEmail: string | null =
            (company.administrationEmail || invoice.customer.email) ?? null;
        if (!customerEmail && invoice.payingOrganizationId) {
            const payingOrganization = await Organization.getByID(invoice.payingOrganizationId);
            if (payingOrganization) {
                customerEmail =
                    (await OrganizationAdminService.getInvoicingToEmail(payingOrganization)) ??
                    null;
            }
        }

        let ubl = '';

        function esc(a: string) {
            return Formatter.escapeHtml(a);
        }

        // The type of a credit note already tells that the amounts are credited, so their sign is inverted
        function price(price: number) {
            return esc((STMath.round((multiplyAmounts * price) / 100) / 100).toFixed(2));
        }

        // Quantities and unit prices are not rounded: multiplied, they have to match the amount of the line
        function decimal(value: number) {
            return esc((value / 100_00).toString());
        }

        // Docs: https://docs.peppol.eu/poacc/billing/3.0/syntax/ubl-invoice/
        // Note: order is important

        // General
        ubl += `<cbc:ID>${esc(invoice.number)}</cbc:ID>`;
        const date = invoice.invoicedAt;
        ubl += `<cbc:IssueDate>${esc(Formatter.dateIso(date))}</cbc:IssueDate>`;

        if (type === 'Invoice') {
            ubl += `<cbc:DueDate>${esc(Formatter.dateIso(new Date(date.getTime() + 1000 * 60 * 60 * 24 * 30)))}</cbc:DueDate>`;
            ubl += '<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>';
        } else {
            ubl += '<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>';
        }

        if (invoice.comments) {
            ubl += `<cbc:Note>${esc(invoice.comments)}</cbc:Note>`;
        }

        ubl += '<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>';
        ubl += `<cbc:BuyerReference>${esc(invoice.organizationId ?? invoice.id)}</cbc:BuyerReference>`;

        if (invoice.reference) {
            ubl += `<cac:OrderReference><cbc:ID>${esc(invoice.reference)}</cbc:ID></cac:OrderReference>`;
        }

        // Attachments
        const filename = invoice.generateCustomerFilename('pdf');
        const base64 = pdfBuffer.toString('base64'); // No escaping needed for invoice charset
        ubl += `
            <cac:AdditionalDocumentReference>
                <cbc:ID>${esc(filename)}</cbc:ID>
                <cac:Attachment>
                    <cbc:EmbeddedDocumentBinaryObject mimeCode="application/pdf" filename="${esc(filename)}">${base64}</cbc:EmbeddedDocumentBinaryObject>
                </cac:Attachment>
            </cac:AdditionalDocumentReference>`;

        // Supplier
        ubl += `
            <cac:AccountingSupplierParty>
                <cac:Party>
                    <cbc:EndpointID schemeID="${esc(sellerPeppolEndpointId.schemeID)}">${esc(sellerPeppolEndpointId.id)}</cbc:EndpointID>
                    <cac:PartyName>
                        <cbc:Name>${esc(seller.fullName)}</cbc:Name>
                    </cac:PartyName>
                    <cac:PostalAddress>
                        <cbc:StreetName>${esc(seller.address.street)} ${esc(seller.address.number)}</cbc:StreetName>
                        <cbc:CityName>${esc(seller.address.city)}</cbc:CityName>
                        <cbc:PostalZone>${esc(seller.address.postalCode)}</cbc:PostalZone>
                        <cac:Country>
                            <cbc:IdentificationCode>${esc(seller.address.country)}</cbc:IdentificationCode>
                        </cac:Country>
                    </cac:PostalAddress>
                    ${
                        seller.VATNumber
                            ? `
                        <cac:PartyTaxScheme>
                            <cbc:CompanyID>${esc(seller.VATNumber)}</cbc:CompanyID>
                            <cac:TaxScheme>
                                <cbc:ID>VAT</cbc:ID>
                            </cac:TaxScheme>
                        </cac:PartyTaxScheme>`
                            : ''
                    }
                    <cac:PartyLegalEntity>
                        <cbc:RegistrationName>${esc(seller.fullName)}</cbc:RegistrationName>
                        <cbc:CompanyID schemeID="${esc(sellerPeppolCompanyId.schemeID)}">${esc(sellerPeppolCompanyId.id)}</cbc:CompanyID>
                    </cac:PartyLegalEntity>
                    ${
                        seller.administrationEmail
                            ? `
                        <cac:Contact>
                            <cbc:ElectronicMail>${esc(seller.administrationEmail)}</cbc:ElectronicMail>
                        </cac:Contact>`
                            : ''
                    }
                </cac:Party>
            </cac:AccountingSupplierParty>`;

        /* const vatUbl = invoice.meta.companyVATNumber
            ? `<cac:PartyTaxScheme>
                    <cbc:CompanyID>${esc(invoice.meta.companyVATNumber.replace(/[^A-z0-9]+/g, ''))}</cbc:CompanyID>
                    <cac:TaxScheme>
                        <cbc:ID>VAT</cbc:ID>
                    </cac:TaxScheme>
                </cac:PartyTaxScheme>`
            : ``;

        const contactUbl = customerEmail
            ? `<cac:Contact>
                    <cbc:ElectronicMail>${esc(customerEmail)}</cbc:ElectronicMail>
                </cac:Contact>`
            : ''; */

        // Customer
        ubl += `
            <cac:AccountingCustomerParty>
                <cac:Party>
                    <cbc:EndpointID schemeID="${esc(customerPeppolEndpointId.schemeID)}">${esc(customerPeppolEndpointId.id)}</cbc:EndpointID>
                    <cac:PartyName>
                        <cbc:Name>${esc(company.fullName)}</cbc:Name>
                    </cac:PartyName>
                    <cac:PostalAddress>
                        <cbc:StreetName>${esc(company.address.street)} ${esc(company.address.number)}</cbc:StreetName>
                        <cbc:CityName>${esc(company.address.city)}</cbc:CityName>
                        <cbc:PostalZone>${esc(company.address.postalCode)}</cbc:PostalZone>
                        <cac:Country>
                            <cbc:IdentificationCode>${esc(company.address.country)}</cbc:IdentificationCode>
                        </cac:Country>
                    </cac:PostalAddress>
                    ${
                        company.VATNumber
                            ? `
                        <cac:PartyTaxScheme>
                            <cbc:CompanyID>${esc(company.VATNumber)}</cbc:CompanyID>
                            <cac:TaxScheme>
                                <cbc:ID>VAT</cbc:ID>
                            </cac:TaxScheme>
                        </cac:PartyTaxScheme>`
                            : ''
                    }
                    <cac:PartyLegalEntity>
                        <cbc:RegistrationName>${esc(company.fullName)}</cbc:RegistrationName>
                        <cbc:CompanyID schemeID="${esc(customerPeppolCompanyId.schemeID)}">${esc(customerPeppolCompanyId.id)}</cbc:CompanyID>
                    </cac:PartyLegalEntity>
                    ${
                        customerEmail
                            ? `
                        <cac:Contact>
                            <cbc:ElectronicMail>${esc(customerEmail)}</cbc:ElectronicMail>
                        </cac:Contact>`
                            : ''
                    }
                </cac:Party>
            </cac:AccountingCustomerParty>`;

        const allItems = InvoicedBalanceItemStruct.sort(
            await InvoicedBalanceItem.select().where('invoiceId', invoice.id).fetch(),
        );
        // PEPPOL doesn't allow lines that aren't subject to VAT next to lines with VAT. A multi-purpose voucher is a way to
        // pay the invoice, so it is an amount that is already paid instead of a line. Also when its purchase was paid
        // twice, which is a discount on the invoice.
        const isUsedVoucher = (item: InvoicedBalanceItem) =>
            item.VATExcempt === VATExcemptReason.MultiPurposeVoucher;
        const invoicedItems = allItems.filter((item) => !isUsedVoucher(item));
        const usedVouchers = allItems
            .filter((item) => isUsedVoucher(item))
            .reduce((sum, item) => sum - item.totalWithoutVAT, 0);
        const VATTotal = invoice.VATTotal.filter(
            (c) =>
                invoicedItems.length === allItems.length ||
                invoicedItems.some(
                    (item) =>
                        item.VATExcempt === c.VATExcempt &&
                        (c.VATExcempt || item.VATPercentage === c.VATPercentage),
                ),
        );
        const totalWithoutVAT = invoice.totalWithoutVAT + usedVouchers;
        const prepaidPrice = paidPrice + usedVouchers;

        // Required for reverse charged VAT. The invoice of a Belgian customer only has it for credits that were bought before
        // the customer moved to Belgium.
        const reverseCharged = invoicedItems.find(
            (item) =>
                item.type === BalanceItemType.CreditUsage && VATService.isReverseCharged([item]),
        );
        const purchase = reverseCharged
            ? (await CreditUsageService.getPurchaseInvoices([reverseCharged.balanceItemId])).get(
                  reverseCharged.balanceItemId,
              )
            : null;
        if (purchase?.invoicedAt && purchase.customer.company?.address) {
            ubl += `<cac:Delivery>
                <cbc:ActualDeliveryDate>${esc(Formatter.dateIso(purchase.invoicedAt))}</cbc:ActualDeliveryDate>
                <cac:DeliveryLocation>
                    <cac:Address>
                        <cac:Country>
                            <cbc:IdentificationCode>${esc(purchase.customer.company.address.country)}</cbc:IdentificationCode>
                        </cac:Country>
                    </cac:Address>
                </cac:DeliveryLocation>
            </cac:Delivery>`;
        }

        // Payment means
        // Codes:
        // 49 = direct debit
        // 48 = bank card
        // 54 = credit card
        // 55 = debit card
        // 59 = SEPA direct debit
        // 68 = Online payment service <- probably way to go for all except tranfer
        // 30 = credit transfer (Payment by credit movement of funds from one account to another.) <- way to go for

        if (!payment) {
            // Het bedrag werd reeds ingehouden van jouw Stripe balans.
            // Don't include payment means information
        } else {
            if (invoice.totalWithVAT < 0) {
                // todo: add how we are going to pay back
                // 99% chance we already have paid back using a refund
                // in other cases we might transfer it manually or it will not have been paid already
            } else {
                if (payment.method === PaymentMethod.Transfer) {
                    const organization = await Organization.getByID(invoice.organizationId, true);
                    const { iban, creditor } = InvoicePaymentHelper.getTransferSettings(
                        payment,
                        organization,
                    );

                    // PEPPOL refuses a transfer without an account
                    if (iban) {
                        ubl += `<cac:PaymentMeans>
                                <cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>
                                ${payment.transferDescription ? `<cbc:PaymentID>${esc(payment.transferDescription)}</cbc:PaymentID>` : ''}
                                <cac:PayeeFinancialAccount>
                                    <cbc:ID>${esc(iban.replace(/\s+/g, ''))}</cbc:ID>
                                    <cbc:Name>${esc(creditor ?? seller.name)}</cbc:Name>
                                </cac:PayeeFinancialAccount>
                            </cac:PaymentMeans>`;
                    }
                } else if (payment.status === PaymentStatus.Succeeded) {
                    const code = 48; // card - don't specify more

                    ubl += `<cac:PaymentMeans>
                        <cbc:PaymentMeansCode>${esc(code.toFixed(0))}</cbc:PaymentMeansCode>
                    </cac:PaymentMeans>`;
                }
            }
        }

        // Tax breakdown
        ubl += `<cac:TaxTotal>
            <cbc:TaxAmount currencyID="EUR">${price(invoice.VATTotalAmount)}</cbc:TaxAmount>`;

        if (VATTotal.length > 0) {
            for (const c of VATTotal) {
                ubl += `<cac:TaxSubtotal>
                        <cbc:TaxableAmount currencyID="EUR">${price(c.taxablePrice)}</cbc:TaxableAmount>
                        <cbc:TaxAmount currencyID="EUR">${price(c.VAT)}</cbc:TaxAmount>
                        <cac:TaxCategory>
                            <cbc:ID>${esc(c.peppolCategoryCode)}</cbc:ID>
                            <cbc:Percent>${esc(c.VATPercentage.toFixed(2))}</cbc:Percent>
                            ${c.VATExcempt ? `<cbc:TaxExemptionReasonCode>${esc(getVATExcemptPeppolExemptionReasonCode(c.VATExcempt) ?? '')}</cbc:TaxExemptionReasonCode>` : ''}
                            ${c.VATExcempt ? `<cbc:TaxExemptionReason>${esc(getVATExcemptInvoiceNote(c.VATExcempt))}</cbc:TaxExemptionReason>` : ''}
                            <cac:TaxScheme>
                                <cbc:ID>VAT</cbc:ID>
                            </cac:TaxScheme>
                        </cac:TaxCategory>
                    </cac:TaxSubtotal>`;
            }
        }

        ubl += '</cac:TaxTotal>';

        // Totals
        // Since sometimes we have invoices that start with a given paid amount, and prices inclusive VAT, we can have rounding issues.
        // In UBL, prices are always exclusive VAT.
        // so start with calculating the rounding error.
        // PayableRoundingAmount
        ubl += `<cac:LegalMonetaryTotal>
            <cbc:LineExtensionAmount currencyID="EUR">${price(totalWithoutVAT)}</cbc:LineExtensionAmount>
            <cbc:TaxExclusiveAmount currencyID="EUR">${price(totalWithoutVAT)}</cbc:TaxExclusiveAmount>
            <cbc:TaxInclusiveAmount currencyID="EUR">${price(invoice.totalWithVAT + usedVouchers - invoice.payableRoundingAmount)}</cbc:TaxInclusiveAmount>
            <cbc:PrepaidAmount currencyID="EUR">${prepaidPrice ? price(prepaidPrice) : '0'}</cbc:PrepaidAmount>
            <cbc:PayableRoundingAmount currencyID="EUR">${price(invoice.payableRoundingAmount)}</cbc:PayableRoundingAmount>
            <cbc:PayableAmount currencyID="EUR">${unpaidPrice ? price(unpaidPrice) : '0'}</cbc:PayableAmount>
        </cac:LegalMonetaryTotal>`;

        // Invoice lines
        for (const item of invoicedItems) {
            // We need to show prices exluding VAT and round here if needed
            let unitPrice = item.unitPrice;
            const totalPrice = item.totalWithoutVAT;
            let quantity = item.quantity;
            //
            // if (invoice.meta.areItemsIncludingVAT) {
            //    unitPrice = invoice.meta.includingVATToExcludingVAT(unitPrice)
            //    price = invoice.meta.includingVATToExcludingVAT(price)
            // }

            // unitPrice cant be negative, quantity can.
            if (unitPrice < 0) {
                quantity = -quantity;
                unitPrice = -unitPrice;
            }

            // Update sign for credit notes
            quantity = quantity * multiplyAmounts;

            ubl += `
                <cac:${type}Line>
                    <cbc:ID>${item.id}</cbc:ID>
                    <cbc:${type === 'Invoice' ? 'Invoiced' : 'Credited'}Quantity unitCode="EA">${decimal(quantity)}</cbc:${type === 'Invoice' ? 'Invoiced' : 'Credited'}Quantity>
                    <cbc:LineExtensionAmount currencyID="EUR">${price(totalPrice)}</cbc:LineExtensionAmount>
                    <cac:Item>
                        ${item.description ? `<cbc:Description>${esc(item.description)}</cbc:Description>` : ''}
                        <cbc:Name>${esc(item.name)}</cbc:Name>
                        <cac:ClassifiedTaxCategory>
                            <cbc:ID>${esc(getPeppolCategoryCode(item))}</cbc:ID>
                            <cbc:Percent>${esc(item.VATPercentage.toFixed(2))}</cbc:Percent>
                            <cac:TaxScheme>
                                <cbc:ID>VAT</cbc:ID>
                            </cac:TaxScheme>
                        </cac:ClassifiedTaxCategory>
                    </cac:Item>
                    <cac:Price>
                        <cbc:PriceAmount currencyID="EUR">${decimal(unitPrice)}</cbc:PriceAmount>
                    </cac:Price>
                </cac:${type}Line>`;
        }

        return `<?xml version="1.0" encoding="UTF-8"?>
                <${type} xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns="urn:oasis:names:specification:ubl:schema:xsd:${type}-2">
                    <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
                    <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
                    ${ubl}
                </${type}>`;
    }

    static async uploadXml(invoice: Invoice, fileContent: Buffer) {
        const fileId = uuidv4();

        let prefix = STAMHOOFD.SPACES_PREFIX ?? '';
        if (prefix.length > 0) {
            prefix += '/';
        }

        const envPrefix = STAMHOOFD.environment !== 'production' ? STAMHOOFD.environment : null;

        if (envPrefix && envPrefix !== (STAMHOOFD.SPACES_PREFIX ?? '')) {
            prefix += envPrefix + '/';
        }

        const key = prefix + 'invoices/' + fileId + '.xml';

        const fileStruct = new File({
            id: fileId,
            server: 'https://' + STAMHOOFD.SPACES_BUCKET + '.' + STAMHOOFD.SPACES_ENDPOINT,
            path: key,
            size: fileContent.byteLength,
            name: invoice.number ?? invoice.id,
            isPrivate: true,
            contentType: 'application/xml',
        });

        const cmd = new PutObjectCommand({
            Bucket: STAMHOOFD.SPACES_BUCKET,
            Key: key,
            Body: fileContent,
            ContentType: 'application/xml',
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
            organizationId: invoice.organizationId,
            userId: null,
        });

        return fileStruct;
    }

    static async generateXml(invoice: Invoice) {
        if (invoice.isReceipt || invoice.didSendPeppol) {
            // Can't update if already generated/sent
            return;
        }

        if (!invoice.customer.company?.customPeppolEndpointId) {
            if (invoice.customer.company?.VATNumber === null) {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Skipping PEPPOL for invoice , recipient not subject to VAT',
                });
                return;
            }

            // Check VAT number is belgian
            if (!invoice.customer.company?.VATNumber.startsWith('BE')) {
                logger.emit({
                    severityNumber: SeverityNumber.DEBUG,
                    body: 'Skipping PEPPOL for invoice , recipient outside Belgium',
                });
                return;
            }
        }

        try {
            const content = await this.buildXml(invoice);

            const file = await this.uploadXml(invoice, Buffer.from(content, 'utf-8'));
            invoice.xml = file;

            await invoice.save();
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.invoice.generate_xml',
                logger,
                body: 'Failed to generate XML',
            });
            return;
        }
    }
}
