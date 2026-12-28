import { Address, Company } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import { Country } from '@stamhoofd/types/Country';
import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';

import { inNavigation } from '../../../tests/helpers/inNavigation';
import STErrorsDefault from '../../errors/STErrorsDefault.vue';
import SaveView from '../../navigation/SaveView.vue';
import EditCompanyView from './EditCompanyView.vue';

const companyNumber = '0411905847';
const address = Address.create({ street: 'Demostraat', number: '12', postalCode: '9000', city: 'Gent', country: Country.Belgium });

/** Edit saved billing details with a VAT number, that are the same in the register. */
function renderView(registered: Partial<RegisteredCompany>) {
    const company = Company.create({ name: 'Ruimtereis', legalForm: CompanyLegalForm.Association, companyNumber, VATNumber: 'BE' + companyNumber, address });
    const request = vi.fn(async () => ({
        data: RegisteredCompany.create({ companyNumber, name: 'Ruimtereis', legalForm: CompanyLegalForm.Association, address, isActive: true, hasVATNumber: false, ...registered }),
    }));
    const saveHandler = vi.fn(async () => {});
    render(inNavigation(() => h(EditCompanyView, { company, isNew: false, saveHandler })), {
        global: {
            provide: {
                $context: { authenticatedServer: { request } },
                reactive_navigation_pop: vi.fn(),
                reactive_navigation_present: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, $isMobile: false } as any },
            components: { SaveView, STErrorsDefault },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
    return { request, saveHandler };
}

const saveButton = page.getByTestId('save-button').first();

test('the VAT number of a company that is no longer liable for VAT is removed when saving without other changes', async () => {
    const { saveHandler } = renderView({ hasVATNumber: false });

    await expect.element(saveButton).toBeEnabled();
    await saveButton.click();

    await vi.waitFor(() => expect(saveHandler).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ VATNumber: null })));
});

test.each([
    { isActive: true, hasVATNumber: true },
    // Most often the wrong number
    { isActive: false, hasVATNumber: false },
])('there is nothing to save when the VAT number stays: %o', async (registered) => {
    const { request } = renderView(registered);

    await vi.waitFor(() => expect(request).toHaveResolved());
    await expect.element(page.getByRole('textbox', { name: 'bv. Ruimtereis' })).toBeVisible();
    await expect.element(saveButton).toBeDisabled();
});
