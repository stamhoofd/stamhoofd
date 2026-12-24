import { Address, Company, Organization } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { Country } from '@stamhoofd/types/Country';
import { expect, test } from 'vitest';
import { getPersonsForLegalForm } from './createStripeBody';

const { Association, Foundation, PrivateLimitedCompany, SoleProprietorship, PublicBody } = CompanyLegalForm;

const director = StripePerson.create({ id: 'director', title: 'Bestuurder', isOwner: true });
const owner = StripePerson.create({ id: 'owner', isOwner: true });
const representative = StripePerson.create({ id: 'representative', isRepresentative: true });

test.each([
    { from: Association, to: Foundation, expected: ['director', 'owner', 'representative'] },
    { from: Association, to: PrivateLimitedCompany, expected: ['director', 'owner', 'representative'] },
    { from: PrivateLimitedCompany, to: Association, expected: ['director', 'representative'] },
    { from: Association, to: PublicBody, expected: [] },
])('keeps the persons who are still right when $from becomes $to', ({ from, to, expected }) => {
    const persons = changeLegalForm(from, to);
    expect(persons.map(p => p.id)).toEqual(expected);
});

test('the directors of an association are not saved as owners of a company', () => {
    expect(changeLegalForm(PrivateLimitedCompany, Foundation).some(p => p.isOwner)).toBe(false);
});

test('a one-person business starts with its own person', () => {
    expect(changeLegalForm(Association, SoleProprietorship)).toMatchObject([{ firstName: '', isRepresentative: true }]);
});

function changeLegalForm(previousLegalForm: CompanyLegalForm, legalForm: CompanyLegalForm) {
    return getPersonsForLegalForm({
        persons: [director, owner, representative],
        previousLegalForm,
        organization: Organization.create({ name: 'Ruimtereis', uri: 'ruimtereis', address: Address.createDefault(Country.Belgium) }),
        company: Company.create({ name: 'Ruimtereis', companyNumber: '0411905847', legalForm }),
        user: null,
    });
}
