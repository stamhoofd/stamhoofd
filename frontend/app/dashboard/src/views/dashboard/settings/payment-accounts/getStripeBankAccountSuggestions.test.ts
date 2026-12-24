import { Address, Company, Organization, OrganizationPrivateMetaData, PayconiqAccount, TransferSettings } from '@stamhoofd/structures';
import { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import { Country } from '@stamhoofd/types/Country';
import { expect, test } from 'vitest';
import { getStripeBankAccountSuggestions } from './getStripeBankAccountSuggestions';

const company = Company.create({ name: 'Ruimtereis vzw' });

function createOrganization() {
    return Organization.create({
        name: 'Ruimtereis',
        uri: 'ruimtereis',
        address: Address.createDefault(Country.Belgium),
        privateMeta: OrganizationPrivateMetaData.create({}),
    });
}

test('suggests every bank account once, starting with the one that already receives online payments', () => {
    const organization = createOrganization();
    organization.privateMeta!.payconiqAccounts = [PayconiqAccount.create({ apiKey: 'key', iban: 'BE62510007547061', name: 'Ruimtereis' })];
    organization.meta.registrationPaymentConfiguration.transferSettings = TransferSettings.create({ iban: 'BE68 5390 0754 7034', creditor: 'Penningmeester' });

    const suggestions = getStripeBankAccountSuggestions({
        organization,
        company,
        mollieAccount: MollieAccount.create({ id: 'org_1', name: 'Ruimtereis', iban: 'BE68539007547034' }),
        mandates: [],
    });
    expect(suggestions.map(s => s.bankAccount)).toMatchObject([
        // Mollie doesn't tell the name
        { iban: 'BE68 5390 0754 7034', holderName: 'Ruimtereis vzw' },
        { iban: 'BE62 5100 0754 7061', holderName: 'Ruimtereis' },
    ]);
});

test('ignores a number that is partly hidden', () => {
    const organization = createOrganization();
    organization.meta.registrationPaymentConfiguration.transferSettings = TransferSettings.create({ iban: 'BE68 **** **** 7034' });
    expect(getStripeBankAccountSuggestions({ organization, company, mollieAccount: null, mandates: [] })).toEqual([]);
});
