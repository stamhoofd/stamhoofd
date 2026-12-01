import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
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
    ContactName: 'organization.contactName',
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

export class FiscalOrganiser {
    static getCompanyNumber(answers: Map<string, RecordAnswer>): string | null {
        return getText(answers, FiscalOrganiserField.CompanyNumber);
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
        if (!getText(answers, FiscalOrganiserField.ContactName)) {
            errors.addError(
                new SimpleError({
                    code: 'invalid_field',
                    message: 'The name of the contact person is required',
                    human: $t('Vul de naam van de contactpersoon voor Belcotax in.'),
                    field: FiscalOrganiserField.ContactName,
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
