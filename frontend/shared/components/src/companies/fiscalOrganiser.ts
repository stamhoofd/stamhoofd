import type { Company, FiscalOrganiserData, RecordSettings } from '@stamhoofd/structures';
import { FiscalOrganiser, TranslatedString } from '@stamhoofd/structures';

/**
 * A fiscal template stores a copy of the organiser, never a reference to a company of the billing settings: the
 * certificates that were issued must not change when the billing settings change.
 */
export function getFiscalOrganiserFromCompany(company: Company): FiscalOrganiserData {
    return {
        name: company.fullName,
        // The billing settings mark a de facto association by leaving out the company number, not by an empty one
        isDeFactoAssociation: company.companyNumber === null && company.VATNumber === null,
        companyNumber: company.companyNumber || company.VATNumber,
        address: company.address,
    };
}

/**
 * The number the editor asks for the organiser, or null when it has none (a de facto association from income year
 * 2026). The number is required whenever it is asked, see FiscalOrganiser.isCompanyNumberRequired.
 */
export function getFiscalCompanyNumberQuestion(year: number, isDeFactoAssociation: boolean): 'companyNumber' | 'referenceNumber' | null {
    if (!FiscalOrganiser.isCompanyNumberRequired(year, isDeFactoAssociation)) {
        return null;
    }
    return isDeFactoAssociation ? 'referenceNumber' : 'companyNumber';
}

/**
 * The company number field as the editor asks it. It is only asked while it is required: a field that stays optional
 * is not shown.
 */
export function getFiscalCompanyNumberRecord(record: RecordSettings, year: number, isDeFactoAssociation: boolean): RecordSettings {
    switch (getFiscalCompanyNumberQuestion(year, isDeFactoAssociation)) {
        case 'companyNumber':
            return record.patch({
                required: true,
                name: TranslatedString.create($t('%wa')),
                description: TranslatedString.create(''),
            });
        case 'referenceNumber':
            return record.patch({
                required: true,
                name: TranslatedString.create($t('Refertenummer')),
                description: TranslatedString.create($t('Het refertenummer dat de feitelijke vereniging bij Belcotax aanvroeg.')),
            });
        case null:
            return record.patch({ required: false });
    }
}
