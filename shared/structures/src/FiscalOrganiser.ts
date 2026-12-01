import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { FiscalDocumentYearHelper } from '@stamhoofd/utility';
import type { Address } from './addresses/Address.js';
import type { RecordAnswer } from './members/records/RecordAnswer.js';
import { RecordAddressAnswer, RecordTextAnswer } from './members/records/RecordAnswer.js';

/**
 * Ids of the template-wide answers that hold the organiser of fiscal certificates (281.86). The template is the only
 * source of this data, so a later change to the organization settings never changes certificates that were issued.
 */
export const FiscalOrganiserField = {
    CompanyName: 'organization.companyName',
    CompanyNumber: 'organization.companyNumber',
    CompanyAddress: 'organization.companyAddress',
    /**
     * The single name field of the contact person, which the XML export of income years before 2026 still asks for
     */
    ContactName: 'organization.contactName',
    ContactFirstName: 'organization.contactFirstName',
    ContactLastName: 'organization.contactLastName',
    Email: 'organization.email',
    Phone: 'organization.phone',
} as const;

function getText(answers: Map<string, RecordAnswer>, id: string): string | null {
    const answer = answers.get(id);
    if (!(answer instanceof RecordTextAnswer)) {
        return null;
    }
    return answer.value?.trim() || null;
}

/**
 * The organiser as stored in the template-wide answers
 */
export type FiscalOrganiserData = {
    name: string | null;
    companyNumber: string | null;
    address: Address | null;
};

export class FiscalOrganiser {
    static getCompanyNumber(answers: Map<string, RecordAnswer>): string | null {
        return getText(answers, FiscalOrganiserField.CompanyNumber);
    }

    static getOrganiser(answers: Map<string, RecordAnswer>): FiscalOrganiserData {
        const address = answers.get(FiscalOrganiserField.CompanyAddress);
        return {
            name: getText(answers, FiscalOrganiserField.CompanyName),
            companyNumber: this.getCompanyNumber(answers),
            address: address instanceof RecordAddressAnswer ? address.address : null,
        };
    }

    /**
     * The billing settings store a Belgian company number as a VAT number when the company has one (BE0123456749),
     * while it is often typed as 0123.456.749.
     */
    static normalizeCompanyNumber(companyNumber: string | null): string | null {
        const normalized = (companyNumber ?? '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .replace(/^BE(?=\d)/, '');
        return normalized || null;
    }

    static isSameOrganiser(a: FiscalOrganiserData, b: FiscalOrganiserData): boolean {
        if ((a.name?.trim() || null) !== (b.name?.trim() || null)) {
            return false;
        }
        if (
            this.normalizeCompanyNumber(a.companyNumber) !==
            this.normalizeCompanyNumber(b.companyNumber)
        ) {
            return false;
        }
        if (!a.address || !b.address) {
            return !a.address && !b.address;
        }
        return a.address.equals(b.address);
    }

    /**
     * The reference number (refertenummer) of an association without company number only existed up to income year
     * 2025. Up to then Belcotax needs one of both. From 2026 onwards the full address replaces it, see validateAddress.
     *
     * This is checked when the template is saved, not per certificate: an empty company number never makes a
     * certificate incomplete for members.
     */
    static isCompanyNumberRequired(year: number): boolean {
        return new FiscalDocumentYearHelper().isXmlExportSupported(year);
    }

    static validateCompanyNumber(answers: Map<string, RecordAnswer>, year: number) {
        if (!this.isCompanyNumberRequired(year) || this.getCompanyNumber(answers)) {
            return;
        }
        throw new SimpleError({
            code: 'invalid_field',
            message: 'The company number or reference number of the organiser is required',
            human: $t(
                'Vul het ondernemingsnummer of refertenummer van de organisator in. Voor fiscale attesten tot en met 2025 is dat verplicht.',
            ),
            field: FiscalOrganiserField.CompanyNumber,
        });
    }

    /**
     * Belcotax zone 2.032: without a company number, the address, postal code, city and country of the organiser
     * are required. The country of an address is always set.
     */
    static validateAddress(answers: Map<string, RecordAnswer>) {
        if (this.getCompanyNumber(answers)) {
            return;
        }
        const answer = answers.get(FiscalOrganiserField.CompanyAddress);
        const address = answer instanceof RecordAddressAnswer ? answer.address : null;

        if (
            !address ||
            !address.street.trim() ||
            !address.postalCode.trim() ||
            !address.city.trim()
        ) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'The address of an organiser without company number is incomplete',
                human: $t(
                    'Vul het volledige adres van de organisator in (straat, postcode, gemeente en land). Zonder ondernemingsnummer is dat verplicht voor Belcotax.',
                ),
                field: FiscalOrganiserField.CompanyAddress,
            });
        }
    }

    /**
     * The contact person of the Belcotax submission. It is not part of the certificates themselves, so it never makes
     * a certificate incomplete: it is only required to publish the template.
     */
    static validateContact(answers: Map<string, RecordAnswer>) {
        const errors = new SimpleErrors();
        if (!getText(answers, FiscalOrganiserField.ContactFirstName)) {
            errors.addError(
                new SimpleError({
                    code: 'invalid_field',
                    message: 'The first name of the contact person is required',
                    human: $t('Vul de voornaam van de contactpersoon voor Belcotax in.'),
                    field: FiscalOrganiserField.ContactFirstName,
                }),
            );
        }
        if (!getText(answers, FiscalOrganiserField.ContactLastName)) {
            errors.addError(
                new SimpleError({
                    code: 'invalid_field',
                    message: 'The last name of the contact person is required',
                    human: $t('Vul de achternaam van de contactpersoon voor Belcotax in.'),
                    field: FiscalOrganiserField.ContactLastName,
                }),
            );
        }
        if (!getText(answers, FiscalOrganiserField.Email)) {
            errors.addError(
                new SimpleError({
                    code: 'invalid_field',
                    message: 'The email address of the contact person is required',
                    human: $t('Vul het e-mailadres van de contactpersoon voor Belcotax in.'),
                    field: FiscalOrganiserField.Email,
                }),
            );
        }
        errors.throwIfNotEmpty();
    }
}
