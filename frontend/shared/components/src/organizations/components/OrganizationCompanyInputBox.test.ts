import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Address, Company } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { Country } from '@stamhoofd/types/Country';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';

import { inNavigation } from '../../../tests/helpers/inNavigation';
import { Validator } from '../../errors/Validator';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import OrganizationCompanyInputBox from './OrganizationCompanyInputBox.vue';

const numberA = '0411905847';
const numberB = '0123456749';

/** The companies in the register. Everything else doesn't exist. */
const register = new Map<string, RegisteredCompany>();
let isRegisterAvailable = true;

const request = vi.fn(async ({ path }: { path: string }) => {
    if (!isRegisterAvailable) {
        throw new SimpleError({ code: 'company_register_unavailable', message: 'Unavailable' });
    }
    const data = register.get(path.split('/').at(-1)!);
    if (!data) {
        throw new SimpleError({ code: 'company_not_found', message: 'Not found' });
    }
    return { data };
});

beforeEach(() => {
    isRegisterAvailable = true;
    register.clear();
    register.set(numberA, createRegisteredCompany(numberA, 'Ruimtereis', { legalForm: CompanyLegalForm.Association, address: createAddress('Demostraat') }));
    register.set(numberB, createRegisteredCompany(numberB, 'Maanreis'));
});

function createAddress(street: string, country = Country.Belgium, number = '12') {
    return Address.create({ street, number, postalCode: '9000', city: 'Gent', country });
}

function createRegisteredCompany(companyNumber: string, name: string, data: Partial<RegisteredCompany> = {}) {
    return RegisteredCompany.create({ companyNumber, name, isActive: true, hasVATNumber: false, ...data });
}

function renderInputBox(initial: Company, isNew: boolean) {
    const company = ref(initial);
    const validator = new Validator();
    const input = ref<InstanceType<typeof OrganizationCompanyInputBox> | null>(null);
    render(inNavigation(() => h(OrganizationCompanyInputBox, {
        'ref': input,
        isNew,
        'company': company.value as Company,
        validator,
        'onPatch:company': (patch: AutoEncoderPatchType<Company>) => {
            company.value = company.value.patch(patch);
        },
    })), {
        global: {
            provide: {
                $context: { authenticatedServer: { request } },
                reactive_navigation_pop: vi.fn(),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isMobile: false } as any },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
    return { company, validator, input };
}

function renderCompany(name: string, country = Country.Belgium) {
    return renderInputBox(Company.create({ name, companyNumber: numberA, address: createAddress('Demostraat', country) }), false);
}

/** Billing details that are not saved yet, with the name and address of the organization. */
function renderNewCompany(name = 'Demovereniging') {
    return renderInputBox(Company.create({ name, address: createAddress('Kerkstraat') }), true);
}

const numberField = page.getByRole('textbox', { name: 'Ondernemingsnummer' });
const nameField = page.getByRole('textbox', { name: 'bv. Ruimtereis' });

test('saves the legal form that is in the name', async () => {
    const { company, validator } = renderCompany('Ruimtereis VZW');
    await expect.element(page.getByTestId('legal-form')).toBeVisible();
    expect(company.value.legalForm).toBeNull();

    await validator.validate();
    expect(company.value.legalForm).toBe(CompanyLegalForm.Association);
});

test('a chosen legal form wins from the name', async () => {
    const { company, validator } = renderCompany('Ruimtereis VZW');
    await page.getByTestId('legal-form').click();
    await page.getByRole('option', { name: 'Stichting' }).click();
    expect(company.value.legalForm).toBe(CompanyLegalForm.Foundation);

    await validator.validate();
    expect(company.value.legalForm).toBe(CompanyLegalForm.Foundation);
});

test('a kerkgenootschap can only be chosen in the Netherlands', async () => {
    const { company, validator } = renderCompany('Ruimtereis', Country.Netherlands);
    await page.getByTestId('legal-form').click();
    await page.getByRole('option', { name: 'Kerkgenootschap' }).click();
    expect(company.value.legalForm).toBe(CompanyLegalForm.ReligiousOrganization);

    const address = company.value.address!.clone();
    address.country = Country.Belgium;
    company.value = company.value.patch({ address });
    await expect.element(page.getByTestId('legal-form')).toHaveTextContent('Kies een rechtsvorm');
    expect(await validator.validate()).toBe(false);
});

async function selectCountry(name: string) {
    await page.getByTestId('country-select').click();
    await page.getByRole('option', { name }).click();
    // The menu is still there while it closes
    await expect.element(page.getByRole('option').first()).not.toBeInTheDocument();
}

test('the VAT number is only asked in the Netherlands', async () => {
    const { company, validator } = renderInputBox(Company.create({ name: 'Ruimtereis', legalForm: CompanyLegalForm.Association, companyNumber: '68750110', VATNumber: 'NL001234567B01', address: createAddress('Demostraat', Country.Netherlands) }), false);
    const field = page.getByText('Enkel verplicht voor wie BTW-plichtig is');
    await expect.element(field).toBeVisible();

    await selectCountry('Frankrijk');
    await expect.element(field).not.toBeInTheDocument();
    await validator.validate();
    expect(company.value.VATNumber).toBeNull();
});

describe('Looking up a company number', () => {
    test('new billing details are filled in, and only visible after the lookup', async () => {
        const { company, input } = renderNewCompany();
        await expect.element(numberField).toBeVisible();
        expect(nameField.query()).toBeNull();
        expect(input.value!.isBlocked).toBe(true);

        await numberField.fill('BE 0411.905.847');

        await expect.element(nameField).toHaveValue('Ruimtereis');
        expect(input.value!.isBlocked).toBe(false);
        expect(company.value).toMatchObject({ companyNumber: numberA, legalForm: CompanyLegalForm.Association });
        expect(company.value.address?.street).toBe('Demostraat');
        // The user can still be typing
        await expect.element(numberField).toHaveValue('BE 0411.905.847');
    });

    test('nothing of the previous number stays behind when the register knows less about the next one', async () => {
        const { company } = renderNewCompany();
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');

        await numberField.fill(numberB);

        await expect.element(nameField).toHaveValue('Maanreis');
        expect(company.value.legalForm).toBeNull();
        expect(company.value.address?.street).toBe('Kerkstraat');
    });

    test('the legal form in the name of the organization is not used for another company', async () => {
        const { company, validator } = renderNewCompany('Demovereniging VZW');
        await numberField.fill(numberB);
        // Before the lookup is done
        await validator.validate();

        await expect.element(nameField).toHaveValue('Maanreis');
        await expect.element(page.getByTestId('legal-form')).toHaveTextContent('Kies een rechtsvorm');
        expect(await validator.validate()).toBe(false);
        expect(company.value.legalForm).toBeNull();
    });

    test('the details are filled in after changing the country back to Belgium', async () => {
        const { company } = renderNewCompany();
        await selectCountry('Nederland');
        await expect.element(nameField).toBeVisible();
        await selectCountry('België');

        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');

        // The register doesn't know this address
        await numberField.fill(numberB);
        await expect.element(nameField).toHaveValue('Maanreis');
        expect(company.value.address).toMatchObject({ street: 'Kerkstraat', country: Country.Belgium });
    });

    test('nothing of the previous number stays behind after checking the address', async () => {
        register.set(numberA, createRegisteredCompany(numberA, 'Ruimtereis', { address: createAddress('de Merodestraat') }));
        const { company, validator } = renderNewCompany();
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');
        await validator.validate();
        expect(company.value.address?.street).toBe('De Merodestraat');

        await numberField.fill(numberB);
        await expect.element(nameField).toHaveValue('Maanreis');
        expect(company.value.address?.street).toBe('Kerkstraat');
    });

    test('nothing of the previous number stays behind when the register is unavailable', async () => {
        const { company } = renderNewCompany();
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');

        isRegisterAvailable = false;
        await numberField.fill(numberB);

        await expect.element(nameField).toHaveValue('Demovereniging');
        expect(company.value.address?.street).toBe('Kerkstraat');
    });

    test('a legal form that the user chose is kept', async () => {
        const { company } = renderNewCompany();
        await page.getByTestId('legal-form').click();
        await page.getByRole('option', { name: 'Stichting' }).click();
        await numberField.fill(numberA);

        await expect.element(nameField).toHaveValue('Ruimtereis');
        expect(company.value.legalForm).toBe(CompanyLegalForm.Foundation);
        await expect.element(page.getByTestId('use-registered-company')).toBeVisible();
    });

    test('a name that the user changed is kept, until the data of the register is used', async () => {
        const { company } = renderNewCompany();
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');
        await nameField.fill('Sterrenreis');
        await numberField.fill(numberB);

        await page.getByTestId('use-registered-company').click();
        await expect.element(nameField).toHaveValue('Maanreis');
        expect(company.value.name).toBe('Maanreis');
    });

    test('nothing of the previous number stays behind after using the data of the register', async () => {
        const { company } = renderNewCompany();
        await page.getByTestId('legal-form').click();
        await page.getByRole('option', { name: 'Stichting' }).click();
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');
        await nameField.fill('Sterrenreis');
        await page.getByTestId('use-registered-company').click();
        await expect.element(nameField).toHaveValue('Ruimtereis');
        expect(company.value.legalForm).toBe(CompanyLegalForm.Association);

        await numberField.fill(numberB);
        await expect.element(nameField).toHaveValue('Maanreis');
        expect(company.value.legalForm).toBeNull();
        expect(company.value.address?.street).toBe('Kerkstraat');
    });

    test('a name that the register does not know is no difference', async () => {
        register.set(numberA, RegisteredCompany.create({ companyNumber: numberA, isActive: true, hasVATNumber: false }));
        const { company, input } = renderCompany('Demovereniging');

        expect(await input.value!.confirmDifferences()).toBe(true);
        expect(company.value.name).toBe('Demovereniging');
    });

    test('a number that does not exist has to be corrected', async () => {
        register.clear();
        const { input } = renderCompany('Ruimtereis VZW');

        await expect.element(page.getByText('We vinden dit ondernemingsnummer niet in de KBO')).toBeVisible();
        expect(input.value!.isBlocked).toBe(true);
        expect(await input.value!.confirmDifferences()).toBe(false);
    });

    test('the details can be filled in when the register is unavailable', async () => {
        isRegisterAvailable = false;
        const { input } = renderNewCompany();
        await numberField.fill(numberA);

        await expect.element(nameField).toHaveValue('Demovereniging');
        expect(input.value!.isBlocked).toBe(false);
        expect(await input.value!.confirmDifferences()).toBe(true);
    });

    test('a stopped company shows a warning and is not filled in', async () => {
        register.set(numberA, createRegisteredCompany(numberA, 'Ruimtereis', { isActive: false }));
        renderNewCompany();
        await numberField.fill(numberA);

        await expect.element(page.getByText('Ruimtereis is stopgezet volgens de KBO')).toBeVisible();
        await expect.element(nameField).toHaveValue('Demovereniging');
    });

    test('a stopped company without a name shows its number', async () => {
        register.set(numberA, RegisteredCompany.create({ companyNumber: numberA, isActive: false, hasVATNumber: false }));
        renderNewCompany();
        await numberField.fill(numberA);

        await expect.element(page.getByText(numberA + ' is stopgezet volgens de KBO')).toBeVisible();
    });

    test('the error of a wrong number disappears as soon as the right number is found', async () => {
        const { validator } = renderNewCompany();
        await numberField.fill('0411905848');
        await validator.validate();
        const error = page.getByText('Dit ondernemingsnummer is ongeldig');
        await expect.element(error).toBeVisible();

        // Still in the field
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');
        await expect.element(error).not.toBeInTheDocument();
    });

    test.each(['VZW Ruimtereis', 'Ruimtereis v.z.w.', 'Ruimtereis asbl'])('%s is another way to write the name in the register', async (name) => {
        const { input } = renderCompany(name);
        expect(await input.value!.confirmDifferences()).toBe(true);
    });

    test.each([
        ['z/n', '-'],
        ['zn', '-'],
        ['s/n', '-'],
        ['zonder nummer', '-'],
        ['-', '-'],
        ['z/n bus 3', '- bus 3'],
    ])('%s is another way to write %s for an address without a number', async (number, registeredNumber) => {
        register.set(numberA, createRegisteredCompany(numberA, 'Ruimtereis', { legalForm: CompanyLegalForm.Association, address: createAddress('Demostraat', Country.Belgium, registeredNumber) }));
        const { input } = renderInputBox(Company.create({ name: 'Ruimtereis VZW', companyNumber: numberA, address: createAddress('Demostraat', Country.Belgium, number) }), false);
        expect(await input.value!.confirmDifferences()).toBe(true);
    });

    test('an address without a number in the register can be filled in and saved', async () => {
        register.set(numberA, createRegisteredCompany(numberA, 'Ruimtereis', { legalForm: CompanyLegalForm.Association, address: createAddress('Demostraat', Country.Belgium, '-') }));
        const { company, validator } = renderNewCompany();
        await numberField.fill(numberA);
        await expect.element(page.getByRole('textbox', { name: 'Straat en nummer' })).toHaveValue('Demostraat -');

        expect(await validator.validate()).toBe(true);
        expect(company.value.address?.number).toBe('-');
    });

    test('the user sees what was filled in before it is saved', async () => {
        const { company, validator, input } = renderNewCompany();
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');

        // Saved while the lookup of another number is still running
        let answer!: () => void;
        request.mockImplementationOnce(async () => {
            await new Promise<void>(resolve => answer = resolve);
            return { data: register.get(numberB)! };
        });
        await numberField.fill(numberB);
        await vi.waitFor(() => expect(answer).toBeDefined());
        await validator.validate();
        const confirmation = input.value!.confirmDifferences();
        answer();

        expect(await confirmation).toBe(false);
        expect(company.value.name).toBe('Maanreis');
        // Visible now
        expect(await input.value!.confirmDifferences()).toBe(true);
    });

    test('a number that changes while saving is not saved yet', async () => {
        const { input } = renderCompany('Ruimtereis VZW');
        expect(await input.value!.confirmDifferences()).toBe(true);

        let answer!: () => void;
        request.mockImplementationOnce(async () => {
            await new Promise<void>(resolve => answer = resolve);
            return { data: register.get(numberB)! };
        });
        await numberField.fill(numberB);
        await vi.waitFor(() => expect(answer).toBeDefined());
        const confirmation = input.value!.confirmDifferences();
        await numberField.fill(numberA);
        answer();

        expect(await confirmation).toBe(false);
        expect(await input.value!.confirmDifferences()).toBe(true);
    });

    test.each([
        { choice: 'keep', isConfirmed: true, name: 'Maanreis VZW' },
        { choice: 'use-register', isConfirmed: true, name: 'Ruimtereis' },
        { choice: 'cancel', isConfirmed: false, name: 'Maanreis VZW' },
    ])('the user chooses which data is right when it is different: $choice', async ({ choice, isConfirmed, name }) => {
        const show = vi.spyOn(CenteredMessage, 'show').mockResolvedValue(choice);
        const { input, company } = renderCompany('Maanreis VZW');

        expect(await input.value!.confirmDifferences()).toBe(isConfirmed);
        expect(show).toHaveBeenCalledWith(expect.objectContaining({
            diff: expect.objectContaining({ items: [expect.objectContaining({ before: 'Maanreis VZW', after: 'Ruimtereis VZW' })] }),
        }));
        expect(company.value.name).toBe(name);
        show.mockRestore();
    });

    test.each([
        { choice: 'keep', VATNumber: null },
        { choice: 'use-register', VATNumber: null },
        { choice: 'cancel', VATNumber: 'BE' + numberA },
    ])('the VAT number of a company that is no longer liable for VAT is removed, unless the user cancels: $choice', async ({ choice, VATNumber }) => {
        const show = vi.spyOn(CenteredMessage, 'show').mockResolvedValue(choice);
        const { input, company } = renderInputBox(Company.create({ name: 'Maanreis VZW', companyNumber: numberA, VATNumber: 'BE' + numberA, address: createAddress('Demostraat') }), false);

        await input.value!.confirmDifferences();
        expect(show).toHaveBeenCalledOnce();
        expect(company.value.VATNumber).toBe(VATNumber);
        show.mockRestore();
    });

    test.each([
        { isActive: true, buttons: ['use-register', 'keep', 'cancel'] },
        { isActive: false, buttons: ['keep', 'cancel'] },
    ])('the data of a stopped company can not be used: active $isActive', async ({ isActive, buttons }) => {
        register.set(numberA, createRegisteredCompany(numberA, 'Ruimtereis', { isActive }));
        const show = vi.spyOn(CenteredMessage, 'show').mockResolvedValue('cancel');
        const { input } = renderCompany('Maanreis VZW');

        expect(await input.value!.confirmDifferences()).toBe(false);
        expect(show.mock.calls[0][0].buttons.map(b => b.value)).toEqual(buttons);
        show.mockRestore();
    });

    test('an unincorporated association has no number', async () => {
        const { company } = renderNewCompany();
        await numberField.fill(numberA);
        await expect.element(nameField).toHaveValue('Ruimtereis');
        await page.getByTestId('legal-form').click();
        await page.getByRole('option', { name: 'Feitelijke vereniging' }).click();

        expect(company.value).toMatchObject({ companyNumber: null, VATNumber: null });
        await expect.element(numberField).not.toBeInTheDocument();
    });

    test('the error of the name disappears when the name is right', async () => {
        const { validator } = renderCompany('');
        await expect.element(nameField).toBeVisible();
        expect(await validator.validate()).toBe(false);
        const error = page.getByText('Gelieve een geldige naam in te vullen');
        await expect.element(error).toBeVisible();

        await nameField.fill('Ruimtereis');
        await page.getByTestId('legal-form').click();
        await page.getByRole('option', { name: 'Stichting' }).click();
        expect(await validator.validate()).toBe(true);
        await expect.element(error).not.toBeInTheDocument();
    });
});
