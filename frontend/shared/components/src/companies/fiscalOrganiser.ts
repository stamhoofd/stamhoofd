import type { Company, FiscalOrganiserData } from '@stamhoofd/structures';
import { FiscalOrganiser } from '@stamhoofd/structures';

/**
 * A fiscal template stores a copy of the organiser, never a reference to a company of the billing settings: the
 * certificates that were issued must not change when the billing settings change.
 */
export function getFiscalOrganiserFromCompany(company: Company): FiscalOrganiserData {
    return {
        name: company.name,
        companyNumber: company.companyNumber || company.VATNumber,
        address: company.address,
    };
}

/**
 * Companies that hold the same organiser data would show up as identical options
 */
export function getDistinctFiscalOrganiserCompanies(companies: Company[]): Company[] {
    const distinct: Company[] = [];
    for (const company of companies) {
        const organiser = getFiscalOrganiserFromCompany(company);
        if (!distinct.some(c => FiscalOrganiser.isSameOrganiser(getFiscalOrganiserFromCompany(c), organiser))) {
            distinct.push(company);
        }
    }
    return distinct;
}

/**
 * The company the stored organiser was copied from, or null when it was entered by hand or the company changed since.
 */
export function findFiscalOrganiserCompany(companies: Company[], organiser: FiscalOrganiserData): Company | null {
    return companies.find(c => FiscalOrganiser.isSameOrganiser(getFiscalOrganiserFromCompany(c), organiser)) ?? null;
}

/**
 * After publishing, the company number of a fiscal template is locked (the certificates that were issued carry it),
 * while its name and address can still change. Pass null as locked while the template is a draft.
 */
export function canChooseFiscalOrganiserCompany(company: Company, locked: { companyNumber: string | null } | null): boolean {
    if (!locked) {
        return true;
    }
    return FiscalOrganiser.normalizeCompanyNumber(getFiscalOrganiserFromCompany(company).companyNumber) === FiscalOrganiser.normalizeCompanyNumber(locked.companyNumber);
}
