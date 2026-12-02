import { Address, Company, FiscalOrganiserField, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { Country } from '@stamhoofd/types/Country';
import { describe, expect, test } from 'vitest';

import { getFiscalCompanyNumberQuestion, getFiscalCompanyNumberRecord, getFiscalOrganiserFromCompany } from './fiscalOrganiser.ts';

const address = Address.create({ street: 'Kerkstraat', number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium });

describe('getFiscalOrganiserFromCompany', () => {
    test('copies a company with its VAT number', () => {
        const company = Company.create({ name: 'Scouts Gent vzw', VATNumber: 'BE0123456749', companyNumber: 'BE0123456749', address });

        expect(getFiscalOrganiserFromCompany(company)).toEqual({
            name: 'Scouts Gent vzw',
            isDeFactoAssociation: false,
            companyNumber: 'BE0123456749',
            address,
        });
    });

    test('copies a company without VAT number', () => {
        const company = Company.create({ name: 'Scouts Gent vzw', companyNumber: '0123.456.749', address });

        expect(getFiscalOrganiserFromCompany(company)).toMatchObject({ isDeFactoAssociation: false, companyNumber: '0123.456.749' });
    });

    test('adds the legal form that the billing settings store separately', () => {
        const company = Company.create({ name: 'Scouts Gent', legalForm: CompanyLegalForm.Association, companyNumber: '0123.456.749', address });

        expect(getFiscalOrganiserFromCompany(company).name).toBe('Scouts Gent VZW');
    });

    test('keeps a company that only has a VAT number a company', () => {
        const company = Company.create({ name: 'Scouts Gent vzw', VATNumber: 'BE0123456749', address });

        expect(getFiscalOrganiserFromCompany(company)).toMatchObject({ isDeFactoAssociation: false, companyNumber: 'BE0123456749' });
    });

    test('marks a company without company number as a de facto association', () => {
        const company = Company.create({ name: 'Scouts Gent', address });

        expect(getFiscalOrganiserFromCompany(company)).toMatchObject({ isDeFactoAssociation: true, companyNumber: null });
    });

    test('keeps a company whose company number is still empty a company', () => {
        const company = Company.create({ name: 'Scouts Gent vzw', companyNumber: '', address });

        expect(getFiscalOrganiserFromCompany(company)).toMatchObject({ isDeFactoAssociation: false, companyNumber: null });
    });
});

describe('getFiscalCompanyNumberQuestion', () => {
    test('asks the company number of a company in every year', () => {
        expect(getFiscalCompanyNumberQuestion(2025, false)).toBe('companyNumber');
        expect(getFiscalCompanyNumberQuestion(2026, false)).toBe('companyNumber');
    });

    test('asks the reference number of a de facto association up to 2025', () => {
        expect(getFiscalCompanyNumberQuestion(2024, true)).toBe('referenceNumber');
        expect(getFiscalCompanyNumberQuestion(2025, true)).toBe('referenceNumber');
    });

    test('asks no number of a de facto association from 2026', () => {
        expect(getFiscalCompanyNumberQuestion(2026, true)).toBeNull();
        expect(getFiscalCompanyNumberQuestion(2027, true)).toBeNull();
    });
});

describe('getFiscalCompanyNumberRecord', () => {
    const record = RecordSettings.create({
        id: FiscalOrganiserField.CompanyNumber,
        name: TranslatedString.create('Ondernemingsnummer of refertenummer'),
        type: RecordType.Text,
        required: false,
    });

    test('asks a required company number', () => {
        const editor = getFiscalCompanyNumberRecord(record, 2026, false);

        expect(editor.required).toBe(true);
        expect(editor.name.toString()).toBe('Ondernemingsnummer');
    });

    test('asks a required reference number up to 2025', () => {
        const editor = getFiscalCompanyNumberRecord(record, 2025, true);

        expect(editor.required).toBe(true);
        expect(editor.name.toString()).toBe('Refertenummer');
    });

    test('leaves the number of a de facto association from 2026 optional, so it is not asked', () => {
        expect(getFiscalCompanyNumberRecord(record, 2026, true).required).toBe(false);
    });
});
