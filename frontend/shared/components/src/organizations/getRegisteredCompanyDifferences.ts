import type { Company } from '@stamhoofd/structures';
import { Address } from '@stamhoofd/structures';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';

/** It doesn't matter how the user wrote that there is no number. */
function isRegisteredAddress(address: Address, registered: Address) {
    const [text, registeredText] = [address, registered].map((a) => {
        return Formatter.slug(a.patch({ number: Address.removeNumberPlaceholder(a.number) }).toString());
    });
    return text === registeredText;
}

/**
 * What is different between the data that is filled in and the company register (KBO).
 */
export function getRegisteredCompanyDifferences(company: Company, registered: RegisteredCompany) {
    // Suggest the legal form in the name when the user also writes it there
    const name = registered.name && CompanyLegalFormHelper.guessFromName(company.name) ? registered.fullName : registered.name;
    const legalForm = company.legalForm;
    const isSameName = name !== null && CompanyLegalFormHelper.isSameName(company.name, name, registered.legalForm);
    const { address } = registered;
    const isAddressDifferent = address && !(company.address && isRegisteredAddress(company.address, address));

    return [
        {
            label: $t('%1JI'),
            before: company.name,
            after: isSameName ? null : name,
        },
        {
            label: $t('%aOC'),
            before: legalForm ? CompanyLegalFormHelper.getName(legalForm, Country.Belgium) : '',
            after: registered.legalForm ? CompanyLegalFormHelper.getName(registered.legalForm, Country.Belgium) : null,
        },
        {
            label: $t('%gR'),
            before: company.address?.toString() ?? '',
            after: isAddressDifferent ? address.toString() : null,
        },
    ].flatMap(({ after, ...difference }) => {
        // The register doesn't always know everything
        return after === null || Formatter.slug(difference.before) === Formatter.slug(after) ? [] : [{ ...difference, after }];
    });
}
