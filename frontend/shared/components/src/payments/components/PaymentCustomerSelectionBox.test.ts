import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { Address, Company, PaymentCustomer } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { Country } from '@stamhoofd/types/Country';
import { beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';

import { inNavigation } from '../../../tests/helpers/inNavigation';
import { Validator } from '../../errors/Validator';
import Radio from '../../inputs/Radio.vue';
import STList from '../../layout/STList.vue';
import STListItem from '../../layout/STListItem.vue';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import PaymentCustomerSelectionBox from './PaymentCustomerSelectionBox.vue';

const number = '0411905847';
const address = Address.create({ street: 'Demostraat', number: '12', postalCode: '9000', city: 'Gent', country: Country.Belgium });
const registered = RegisteredCompany.create({ companyNumber: number, name: 'Ruimtereis', legalForm: CompanyLegalForm.Association, address, isActive: true, hasVATNumber: true });

const request = vi.fn(async ({ path }: { path: string }) => {
    if (path !== '/registered-companies/' + number) {
        throw new SimpleError({ code: 'company_not_found', message: 'Not found' });
    }
    return { data: registered };
});

beforeEach(() => {
    request.mockClear();
});

function renderBox(initial: PaymentCustomer | null, customers: PaymentCustomer[] = []) {
    const customer = ref(initial);
    const validator = new Validator();
    const box = ref<InstanceType<typeof PaymentCustomerSelectionBox> | null>(null);
    render(inNavigation(() => h(PaymentCustomerSelectionBox, {
        'ref': box,
        'customer': customer.value as PaymentCustomer | null,
        customers,
        validator,
        'onPatch:customer': (patch: AutoEncoderPatchType<PaymentCustomer> | PaymentCustomer) => {
            customer.value = patch.isPut() ? patch : customer.value!.patch(patch);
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
            components: { Radio, STList, STListItem },
        },
    });
    return { customer, validator, box };
}

const numberField = page.getByRole('textbox', { name: 'Ondernemingsnummer' });
const nameField = page.getByRole('textbox', { name: 'bv. Ruimtereis' });

test('a new company customer is filled in from the register', async () => {
    const { customer, validator, box } = renderBox(null);
    await page.getByText('Bedrijf of organisatie').click();
    await expect.element(numberField).toBeVisible();
    expect(await validator.validate()).toBe(false);
    await expect.element(page.getByText('Kies een rechtsvorm').last()).toBeVisible();

    await numberField.fill(number);
    await expect.element(nameField).toHaveValue('Ruimtereis');

    expect(await validator.validate()).toBe(true);
    expect(await box.value!.confirmDifferences()).toBe(true);
    expect(customer.value!.company).toMatchObject({ name: 'Ruimtereis', companyNumber: number, VATNumber: 'BE' + number, legalForm: CompanyLegalForm.Association });
    expect(customer.value!.company!.address?.toString()).toBe(address.toString());
});

test('nothing is looked up or asked for a customer that was already used', async () => {
    const existing = PaymentCustomer.create({ company: Company.create({ name: 'Maanreis', companyNumber: number, address }) });
    const { validator, box } = renderBox(existing, [existing]);
    await expect.element(page.getByText('Maanreis')).toBeVisible();

    expect(await validator.validate()).toBe(true);
    expect(await box.value!.confirmDifferences()).toBe(true);
    expect(request).not.toHaveBeenCalled();
});

test('asks which data is right for other billing details', async () => {
    const show = vi.spyOn(CenteredMessage, 'show').mockResolvedValue('use-register');
    const existing = PaymentCustomer.create({ company: Company.create({ name: 'Maanreis VZW', companyNumber: number, address }) });
    const { customer, validator, box } = renderBox(existing, [existing]);
    await page.getByText('Andere', { exact: true }).click();
    await expect.element(nameField).toHaveValue('Maanreis VZW');

    expect(await validator.validate()).toBe(true);
    expect(await box.value!.confirmDifferences()).toBe(true);
    expect(show).toHaveBeenCalledOnce();
    expect(customer.value!.company!.name).toBe('Ruimtereis');
    show.mockRestore();
});

test('the VAT number is removed when the company no longer has one', async () => {
    request.mockResolvedValueOnce({ data: registered.patch({ hasVATNumber: false }) });
    const existing = PaymentCustomer.create({ company: Company.create({ name: 'Ruimtereis', companyNumber: number, VATNumber: 'BE' + number, legalForm: CompanyLegalForm.Association, address }) });
    const { customer, validator, box } = renderBox(existing, [existing]);
    await page.getByText('Andere', { exact: true }).click();
    await expect.element(nameField).toHaveValue('Ruimtereis');

    expect(await validator.validate()).toBe(true);
    expect(await box.value!.confirmDifferences()).toBe(true);
    expect(customer.value!.company).toMatchObject({ companyNumber: number, VATNumber: null });
});

test('a private person is not looked up', async () => {
    const { validator, box } = renderBox(PaymentCustomer.create({ firstName: 'Kim', lastName: 'Demo' }));
    await expect.element(numberField).not.toBeInTheDocument();

    expect(await validator.validate()).toBe(true);
    expect(await box.value!.confirmDifferences()).toBe(true);
});

test('a company number that does not exist gives an error', async () => {
    const { validator, box } = renderBox(PaymentCustomer.create({ company: Company.create({ name: 'Maanreis VZW', companyNumber: '0123456749', address }) }));
    await expect.element(numberField).toBeVisible();

    expect(await validator.validate()).toBe(true);
    await expect(box.value!.confirmDifferences()).rejects.toThrow('Company not found in the company register');
});

test('an unincorporated association keeps its legal form', async () => {
    const existing = PaymentCustomer.create({ company: Company.create({ name: 'Maanreis', address }) });
    const { customer, validator, box } = renderBox(existing, [existing]);
    await page.getByText('Andere', { exact: true }).click();
    await expect.element(nameField).toHaveValue('Maanreis');
    await expect.element(numberField).not.toBeInTheDocument();

    expect(await validator.validate()).toBe(true);
    expect(await box.value!.confirmDifferences()).toBe(true);
    expect(customer.value!.company).toMatchObject({ companyNumber: null, VATNumber: null, legalForm: CompanyLegalForm.UnincorporatedAssociation });
    expect(request).not.toHaveBeenCalled();
});

test('the VAT number of a Dutch company is kept', async () => {
    const dutchAddress = address.patch({ country: Country.Netherlands, postalCode: '1012 AB', city: 'Amsterdam' });
    const existing = PaymentCustomer.create({ company: Company.create({ name: 'Maanreis', companyNumber: '68750110', VATNumber: 'NL001234567B01', legalForm: CompanyLegalForm.Association, address: dutchAddress }) });
    const { customer, box } = renderBox(existing, [existing]);
    await page.getByText('Andere', { exact: true }).click();
    await expect.element(page.getByText('Enkel verplicht voor wie BTW-plichtig is')).toBeVisible();

    expect(await box.value!.confirmDifferences()).toBe(true);
    expect(customer.value!.company!.VATNumber).toBe('NL001234567B01');
    expect(request).not.toHaveBeenCalled();
});
