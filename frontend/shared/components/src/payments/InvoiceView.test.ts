import { Address, Company, Invoice, Organization, PaymentCustomer, Platform } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import InvoiceView from './InvoiceView.vue';

const seller = Organization.create({ name: 'Verkoper' });
const payer = Organization.create({ name: 'Klant' });

function renderInvoice(organization: Organization) {
    const invoice = Invoice.create({
        number: '2026-00001',
        organizationId: seller.id,
        payingOrganizationId: payer.id,
        seller: Company.create({ name: seller.name }),
        customer: PaymentCustomer.create({ company: Company.create({ name: payer.name, address: Address.createDefault(Country.Belgium) }) }),
    });

    return render(InvoiceView, {
        props: { invoice },
        global: {
            stubs: { STNavigationBar: true, InvoiceItemsBox: true, CustomerDefinitionListItems: true },
            directives: { tooltip: {} },
            provide: {
                $context: { organization, platform: Platform.create({}), user: null, authenticatedServer: { request: vi.fn() } },
                reactive_navigation_show: vi.fn(),
            },
            config: { globalProperties: { $t: (globalThis as any).$t, STAMHOOFD: (globalThis as any).STAMHOOFD, formatDate: String, formatPrice: String, capitalizeFirstLetter: Formatter.capitalizeFirstLetter.bind(Formatter) } as any },
        },
    });
}

test('only the seller can retry an invoice that could not be generated', () => {
    expect(renderInvoice(seller).container.querySelector('.error-box')).not.toBeNull();
    expect(renderInvoice(payer).container.querySelector('.error-box')).toBeNull();
});

test('the title is the other party', () => {
    expect(renderInvoice(seller).container.querySelector('h1')?.textContent.trim()).toBe('Klant');
    expect(renderInvoice(payer).container.querySelector('h1')?.textContent.trim()).toBe('Verkoper');
});
