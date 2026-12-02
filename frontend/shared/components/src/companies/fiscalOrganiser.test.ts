import { Address, Company } from '@stamhoofd/structures';
import type { FiscalOrganiserData } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { describe, expect, test } from 'vitest';

import { canChooseFiscalOrganiserCompany, findFiscalOrganiserCompany, getDistinctFiscalOrganiserCompanies } from './fiscalOrganiser.ts';

function address(street: string) {
    return Address.create({ street, number: '1', postalCode: '9000', city: 'Gent', country: Country.Belgium });
}

const vzw = Company.create({
    name: 'Scouts Gent vzw',
    VATNumber: 'BE0123456749',
    companyNumber: 'BE0123456749',
    address: address('Kerkstraat'),
});

const feitelijke = Company.create({
    name: 'Scouts Gent',
    address: address('Dorpsstraat'),
});

describe('findFiscalOrganiserCompany', () => {
    test('finds the company the organiser was copied from', () => {
        const stored: FiscalOrganiserData = {
            name: ' Scouts Gent vzw ',
            companyNumber: '0123.456.749',
            address: address('Kerkstraat'),
        };

        expect(findFiscalOrganiserCompany([feitelijke, vzw], stored)).toBe(vzw);
    });

    test('finds a company without company number', () => {
        const stored: FiscalOrganiserData = { name: 'Scouts Gent', companyNumber: null, address: address('Dorpsstraat') };

        expect(findFiscalOrganiserCompany([vzw, feitelijke], stored)).toBe(feitelijke);
    });

    test('finds nothing when one of name, company number or address differs', () => {
        const stored: FiscalOrganiserData = { name: 'Scouts Gent vzw', companyNumber: '0123456749', address: address('Kerkstraat') };

        expect(findFiscalOrganiserCompany([vzw], { ...stored, name: 'Scouts Gent' })).toBeNull();
        expect(findFiscalOrganiserCompany([vzw], { ...stored, companyNumber: '0987654321' })).toBeNull();
        expect(findFiscalOrganiserCompany([vzw], { ...stored, companyNumber: null })).toBeNull();
        expect(findFiscalOrganiserCompany([vzw], { ...stored, address: address('Dorpsstraat') })).toBeNull();
        expect(findFiscalOrganiserCompany([vzw], { ...stored, address: null })).toBeNull();
        expect(findFiscalOrganiserCompany([], stored)).toBeNull();
    });

    test('finds the company once it was edited to hold the stored organiser', () => {
        const stored: FiscalOrganiserData = { name: 'Scouts Gent vzw', companyNumber: '0123456749', address: address('Nieuwstraat') };
        const company = vzw.clone();

        expect(findFiscalOrganiserCompany([company], stored)).toBeNull();

        company.address = address('Nieuwstraat');
        expect(findFiscalOrganiserCompany([company], stored)).toBe(company);
    });
});

describe('getDistinctFiscalOrganiserCompanies', () => {
    test('shows companies with the same organiser data once', () => {
        const duplicate = Company.create({
            name: vzw.name,
            companyNumber: '0123456749',
            address: address('Kerkstraat'),
            administrationEmail: 'boekhouding@example.com',
        });

        expect(getDistinctFiscalOrganiserCompanies([vzw, feitelijke, duplicate])).toEqual([vzw, feitelijke]);
    });
});

describe('canChooseFiscalOrganiserCompany', () => {
    test('allows every company on a draft', () => {
        expect(canChooseFiscalOrganiserCompany(vzw, null)).toBe(true);
        expect(canChooseFiscalOrganiserCompany(feitelijke, null)).toBe(true);
    });

    test('only allows companies with the locked company number after publishing', () => {
        expect(canChooseFiscalOrganiserCompany(vzw, { companyNumber: '0123.456.749' })).toBe(true);
        expect(canChooseFiscalOrganiserCompany(feitelijke, { companyNumber: '0123.456.749' })).toBe(false);
        expect(canChooseFiscalOrganiserCompany(vzw, { companyNumber: '0987654321' })).toBe(false);
    });

    test('only allows companies without company number when none was published', () => {
        expect(canChooseFiscalOrganiserCompany(feitelijke, { companyNumber: null })).toBe(true);
        expect(canChooseFiscalOrganiserCompany(vzw, { companyNumber: null })).toBe(false);
    });
});
