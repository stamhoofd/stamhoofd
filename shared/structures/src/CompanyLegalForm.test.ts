import { Country } from '@stamhoofd/types/Country';
import { Address } from './addresses/Address.js';
import { Company } from './Company.js';
import { CompanyLegalForm, CompanyLegalFormHelper } from './CompanyLegalForm.js';

describe('CompanyLegalForm', () => {
    test.each([
        ['Ruimtereis VZW', CompanyLegalForm.Association],
        ['Ruimtereis v.z.w.', CompanyLegalForm.Association],
        ['VZW Ruimtereis', CompanyLegalForm.Association],
        ['Ruimtereis (vzw)', CompanyLegalForm.Association],
        ['Ruimtereis-VZW', CompanyLegalForm.Association],
        ['Ruimtereis B.V.', CompanyLegalForm.PrivateLimitedCompany],
        ['Stichting Ruimtereis', CompanyLegalForm.Foundation],
        ['Maatschap Ruimtereis', CompanyLegalForm.CivilPartnership],
        ['Ruimtereis', null],
        // Only complete words
        ['Bvlgari', null],
        ['Envzwart', null],
        // CV is a cooperative in Belgium, but a limited partnership in the Netherlands
        ['Ruimtereis CV', null],
    ])('the legal form in the name %s is %s', (name, expected) => {
        expect(CompanyLegalFormHelper.guessFromName(name)).toBe(expected);
    });

    test.each([
        ['Ruimtereis', CompanyLegalForm.Association, 'Ruimtereis VZW'],
        ['Ruimtereis', CompanyLegalForm.LimitedPartnership, 'Ruimtereis CommV'],
        // Only when it isn't in the name yet
        ['VZW Ruimtereis', CompanyLegalForm.Association, 'VZW Ruimtereis'],
        ['Ruimtereis CV', CompanyLegalForm.Cooperative, 'Ruimtereis CV'],
        ['Voyage SA', CompanyLegalForm.PublicLimitedCompany, 'Voyage SA'],
        ['Voyage S.C.R.L.', CompanyLegalForm.Cooperative, 'Voyage S.C.R.L.'],
        ['Voyage SComm', CompanyLegalForm.LimitedPartnership, 'Voyage SComm'],
        ['SA Ruimtereis', CompanyLegalForm.Association, 'SA Ruimtereis VZW'],
        ['Ruimtereis', CompanyLegalForm.SoleProprietorship, 'Ruimtereis'],
        ['Ruimtereis', null, 'Ruimtereis'],
        ['', CompanyLegalForm.Association, ''],
    ])('the Belgian name of %s (%s) is %s', (name, form, expected) => {
        expect(CompanyLegalFormHelper.addToBelgianName(name, form)).toBe(expected);
    });

    test.each([
        ['Ruimtereis', 'VZW Ruimtereis', CompanyLegalForm.Association, true],
        ['Ruimtereis', 'Ruimtereis v.z.w.', CompanyLegalForm.Association, true],
        ['Ruimtereis IVZW', 'Ruimtereis', CompanyLegalForm.Association, true],
        ['Ruimtereis', 'Ruimtereis CV', CompanyLegalForm.Cooperative, true],
        ['Ruimtereis', 'Ruimtereis CV', CompanyLegalForm.Association, false],
        ['Ruimtereis', 'Ruimtereis NV', CompanyLegalForm.Association, false],
        ['Café Ruimte-reis', 'CAFE RUIMTEREIS', null, true],
        ['Ruimtereis', 'Maanreis VZW', CompanyLegalForm.Association, false],
    ])('%s and %s (%s) are the same name: %s', (a, b, form, expected) => {
        expect(CompanyLegalFormHelper.isSameName(a, b, form)).toBe(expected);
    });

    test.each([
        ['a Belgian association', Country.Belgium, '0411905847', 'Ruimtereis VZW'],
        ['a Dutch association', Country.Netherlands, '12345678', 'Ruimtereis'],
        ['an unincorporated association', Country.Belgium, null, 'Ruimtereis'],
    ])('the full name of %s', (_, country, companyNumber, expected) => {
        const company = Company.create({
            name: 'Ruimtereis',
            companyNumber,
            legalForm: CompanyLegalForm.Association,
            address: Address.create({
                street: 'Demostraat',
                number: '12',
                postalCode: '9000',
                city: 'Gent',
                country,
            }),
        });
        expect(company.fullName).toBe(expected);
    });

    test.each([
        [CompanyLegalForm.SoleProprietorship, 'one-person', false],
        [CompanyLegalForm.Association, 'directors', true],
        [CompanyLegalForm.UnincorporatedAssociation, 'directors', true],
        [CompanyLegalForm.Foundation, 'directors', false],
        [CompanyLegalForm.PrivateLimitedCompany, 'directors-and-owners', false],
        [CompanyLegalForm.PublicBody, null, false],
    ])('who is behind a %s', (form, stakeholders, areDirectorsOwners) => {
        expect(CompanyLegalFormHelper.getStakeholders(form)).toBe(stakeholders);
        expect(CompanyLegalFormHelper.areDirectorsOwners(form)).toBe(areDirectorsOwners);
    });

    test('a kerkgenootschap only exists in the Netherlands', () => {
        const form = CompanyLegalForm.ReligiousOrganization;
        expect(CompanyLegalFormHelper.getAll(Country.Netherlands)).toContain(form);
        expect(CompanyLegalFormHelper.getAll(Country.Belgium)).not.toContain(form);
    });

    test('a company without a company number is an unincorporated association', () => {
        const company = Company.create({ name: 'Ruimtereis' });
        expect(company.resolvedLegalForm).toBe(CompanyLegalForm.UnincorporatedAssociation);
    });

    test('the legal form of a company with a company number has to be asked first', () => {
        const company = Company.create({ name: 'Ruimtereis', companyNumber: '0411905847' });
        expect(company.resolvedLegalForm).toBeNull();
        company.legalForm = CompanyLegalForm.Association;
        expect(company.resolvedLegalForm).toBe(CompanyLegalForm.Association);
    });

    test('a legal form that is no longer right does not count without a company number', () => {
        const company = Company.create({
            name: 'Ruimtereis',
            legalForm: CompanyLegalForm.Association,
        });
        expect(company.resolvedLegalForm).toBe(CompanyLegalForm.UnincorporatedAssociation);
    });
});
