import type { Company } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { Country } from '@stamhoofd/types/Country';
import type Stripe from 'stripe';

type BusinessType = {
    business_type?: Stripe.AccountCreateParams.BusinessType;
    structure?: Stripe.AccountCreateParams.Company.Structure;
};

/**
 * Every country has its own list of structures at Stripe. These are the ones of Belgium and the Netherlands.
 */
function getBusinessType(legalForm: CompanyLegalForm, country: Country): BusinessType {
    switch (legalForm) {
        case CompanyLegalForm.Association:
        case CompanyLegalForm.Foundation:
        case CompanyLegalForm.ReligiousOrganization:
            return { business_type: 'non_profit', structure: 'incorporated_non_profit' };
        case CompanyLegalForm.UnincorporatedAssociation:
            return { business_type: 'non_profit', structure: 'unincorporated_non_profit' };
        case CompanyLegalForm.PrivateLimitedCompany:
        case CompanyLegalForm.Cooperative:
            return { business_type: 'company', structure: 'private_corporation' };
        case CompanyLegalForm.PublicLimitedCompany:
            return { business_type: 'company', structure: 'public_corporation' };
        case CompanyLegalForm.GeneralPartnership:
        case CompanyLegalForm.LimitedPartnership:
            return {
                business_type: 'company',
                // These have no legal personality in the Netherlands
                structure:
                    country === Country.Netherlands
                        ? 'unincorporated_partnership'
                        : 'incorporated_partnership',
            };
        case CompanyLegalForm.CivilPartnership:
            return { business_type: 'company', structure: 'unincorporated_partnership' };
        case CompanyLegalForm.SoleProprietorship:
            return { business_type: 'individual' };
        case CompanyLegalForm.PublicBody: // Stripe only has a type for governments in the United States
        case CompanyLegalForm.Other:
            return {};
    }
}

/**
 * The data of a company in the format of Stripe, to fill in when an account is created. What we don't know is left out,
 * so Stripe asks it.
 */
export function getStripeCompanyData(company: Company): Stripe.AccountCreateParams {
    const address = company.address;
    if (!address || address.country === Country.Other) {
        return {};
    }

    const legalForm = company.resolvedLegalForm;
    const { business_type, structure } = legalForm
        ? getBusinessType(legalForm, address.country)
        : {};

    if (business_type === 'individual') {
        // Stripe asks the data of the person
        return { country: address.country, business_type };
    }

    const isBelgiumOrNetherlands =
        address.country === Country.Belgium || address.country === Country.Netherlands;

    // Company numbers of other countries can contain letters
    const companyNumber = isBelgiumOrNetherlands
        ? company.companyNumber?.replace(/\D/g, '')
        : company.companyNumber?.trim();

    return {
        country: address.country,
        business_type,
        company: {
            name: company.name,
            structure: isBelgiumOrNetherlands ? structure : undefined,
            tax_id: companyNumber || undefined,
            vat_id: company.VATNumber || undefined,
            address: {
                line1: `${address.street} ${address.number}`.trim() || undefined,
                postal_code: address.postalCode || undefined,
                city: address.city || undefined,
                country: address.country,
            },
        },
    };
}
