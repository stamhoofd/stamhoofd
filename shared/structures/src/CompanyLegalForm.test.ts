import { Country } from '@stamhoofd/types/Country';
import { Company } from './Company.js';
import { CompanyLegalForm, CompanyLegalFormHelper } from './CompanyLegalForm.js';

describe('CompanyLegalForm', () => {
    test.each([
        ['Ruimtereis VZW', CompanyLegalForm.Association],
        ['Ruimtereis v.z.w.', CompanyLegalForm.Association],
        ['VZW Ruimtereis', CompanyLegalForm.Association],
        ['Ruimtereis (vzw)', CompanyLegalForm.Association],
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
