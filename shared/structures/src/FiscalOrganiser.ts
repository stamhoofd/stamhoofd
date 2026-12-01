import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { FiscalDocumentYearHelper } from '@stamhoofd/utility';
import type { Address } from './addresses/Address.js';
import type { RecordAnswer } from './members/records/RecordAnswer.js';
import {
    RecordAddressAnswer,
    RecordCheckboxAnswer,
    RecordTextAnswer,
} from './members/records/RecordAnswer.js';

/**
 * Ids of the template-wide answers that hold the organiser of fiscal certificates (281.86). The template is the only
 * source of this data, so a later change to the organization settings never changes certificates that were issued.
 */
export const FiscalOrganiserField = {
    CompanyName: 'organization.companyName',
    /**
     * Checked when the organiser is a de facto association (feitelijke vereniging), which has no company number. Up
     * to income year 2025 the company number field then holds its reference number (refertenummer).
     */
    DeFactoAssociation: 'organization.isDeFactoAssociation',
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
    isDeFactoAssociation: boolean;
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
            isDeFactoAssociation: this.isDeFactoAssociation(answers),
            companyNumber: this.getCompanyNumber(answers),
            address: address instanceof RecordAddressAnswer ? address.address : null,
        };
    }

    /**
     * Templates from before the checkbox only have a company number: without one, the organiser can only be a de facto
     * association.
     */
    static isDeFactoAssociation(answers: Map<string, RecordAnswer>): boolean {
        const answer = answers.get(FiscalOrganiserField.DeFactoAssociation);
        if (answer instanceof RecordCheckboxAnswer) {
            return answer.selected;
        }
        return !this.getCompanyNumber(answers);
    }

    /**
     * A company has a company number. The reference number (refertenummer) of a de facto association only existed up
     * to income year 2025, so up to then Belcotax needs it. From 2026 onwards a de facto association has no number and
     * the full address replaces it, see validateAddress.
     *
     * This is checked when the template is saved, not per certificate: an empty company number never makes a
     * certificate incomplete for members.
     */
    static isCompanyNumberRequired(year: number, isDeFactoAssociation: boolean): boolean {
        return !isDeFactoAssociation || new FiscalDocumentYearHelper().isXmlExportSupported(year);
    }

    static validateCompanyNumber(answers: Map<string, RecordAnswer>, year: number) {
        const isDeFactoAssociation = this.isDeFactoAssociation(answers);
        const companyNumber = this.getCompanyNumber(answers);

        if (!this.isCompanyNumberRequired(year, isDeFactoAssociation)) {
            if (!companyNumber) {
                return;
            }
            // Belcotax would take it for the company number of the organiser
            throw new SimpleError({
                code: 'invalid_field',
                message: 'A de facto association has no company number from income year 2026',
                human: $t(
                    'Een feitelijke vereniging heeft geen ondernemingsnummer. Vanaf 2026 bestaat het refertenummer niet meer: laat het nummer leeg.',
                ),
                field: FiscalOrganiserField.CompanyNumber,
            });
        }
        if (companyNumber) {
            return;
        }
        if (isDeFactoAssociation) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'The reference number of the de facto association is required',
                human: $t(
                    'Vul het refertenummer van de feitelijke vereniging in. Voor fiscale attesten tot en met 2025 is dat verplicht.',
                ),
                field: FiscalOrganiserField.CompanyNumber,
            });
        }
        throw new SimpleError({
            code: 'invalid_field',
            message: 'The company number of the organiser is required',
            human: $t(
                'Vul het ondernemingsnummer van de organisator in, of duid aan dat het een feitelijke vereniging is.',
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
