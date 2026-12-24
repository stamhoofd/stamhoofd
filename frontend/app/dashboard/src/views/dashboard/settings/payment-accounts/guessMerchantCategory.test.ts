import { Address, Company, Organization } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { MerchantCategory } from '@stamhoofd/structures/MerchantCategory.js';
import { Country } from '@stamhoofd/types/Country';
import { expect, test } from 'vitest';
import { guessMerchantCategory } from './guessMerchantCategory';

const { Association, PrivateLimitedCompany, PublicBody, ReligiousOrganization } = CompanyLegalForm;

test.each([
    ['Dansschool Maan', Association, MerchantCategory.Dance],
    ['Basisschool Maan', Association, MerchantCategory.School],
    ['KFC Maan', Association, MerchantCategory.SportsClub],
    ['Maan', ReligiousOrganization, MerchantCategory.Religion],
    ['Maan', PublicBody, MerchantCategory.Government],
    // The name says more than the legal form
    ['Harmonie Maan', PublicBody, MerchantCategory.Music],
    ['Maan', Association, MerchantCategory.Association],
    ['Maan', PrivateLimitedCompany, null],
])('%s as %s', (name, legalForm, expected) => {
    const organization = Organization.create({ name, uri: 'maan', address: Address.createDefault(Country.Belgium) });
    const company = Company.create({ name, companyNumber: '0411905847', legalForm });
    expect(guessMerchantCategory(organization, company)).toBe(expected);
});
