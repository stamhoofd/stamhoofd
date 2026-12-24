import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { Address, Company } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { Country } from '@stamhoofd/types/Country';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';

import { Validator } from '../../errors/Validator';
import CompanyInputBox from './CompanyInputBox.vue';

function renderCompany(name: string, props: Record<string, unknown> = {}, country = Country.Belgium) {
    const company = ref(Company.create({
        name,
        companyNumber: '0411905847',
        address: Address.create({ street: 'Demostraat', number: '12', postalCode: '9000', city: 'Gent', country }),
    }));
    const validator = new Validator();
    render(() => h(CompanyInputBox, {
        ...props,
        'company': company.value as Company,
        validator,
        'onPatch:company': (patch: AutoEncoderPatchType<Company>) => {
            company.value = company.value.patch(patch);
        },
    }), {
        global: {
            provide: {
                $context: { authenticatedServer: { request: vi.fn() } },
                reactive_navigation_pop: vi.fn(),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isMobile: false } as any },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
    return { company, validator };
}

test('saves the legal form that is in the name', async () => {
    const { company, validator } = renderCompany('Ruimtereis VZW', { askLegalForm: true });
    await expect.element(page.getByTestId('legal-form')).toBeVisible();
    expect(company.value.legalForm).toBeNull();

    await validator.validate();
    expect(company.value.legalForm).toBe(CompanyLegalForm.Association);
});

test('a chosen legal form wins from the name', async () => {
    const { company, validator } = renderCompany('Ruimtereis VZW', { askLegalForm: true });
    await page.getByTestId('legal-form').click();
    await page.getByRole('dialog').getByText('Stichting').click();
    expect(company.value.legalForm).toBe(CompanyLegalForm.Foundation);

    await validator.validate();
    expect(company.value.legalForm).toBe(CompanyLegalForm.Foundation);
});

test('does not ask or save the legal form of a customer', async () => {
    const { company, validator } = renderCompany('Ruimtereis VZW');
    await validator.validate();
    expect(page.getByTestId('legal-form').elements()).toHaveLength(0);
    expect(company.value.legalForm).toBeNull();
});

test('a kerkgenootschap can only be chosen in the Netherlands', async () => {
    const { company, validator } = renderCompany('Ruimtereis', { askLegalForm: true }, Country.Netherlands);
    await page.getByTestId('legal-form').click();
    // This one has no company number
    expect(page.getByRole('option', { name: 'Informele vereniging' }).elements()).toHaveLength(0);
    await page.getByRole('option', { name: 'Kerkgenootschap' }).click();
    expect(company.value.legalForm).toBe(CompanyLegalForm.ReligiousOrganization);

    const address = company.value.address!.clone();
    address.country = Country.Belgium;
    company.value = company.value.patch({ address });
    await expect.element(page.getByTestId('legal-form')).toHaveTextContent('Kies een rechtsvorm');
    await validator.validate();
    expect(company.value.legalForm).toBeNull();
});
