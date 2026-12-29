import { CartItem, Product, UitpasNumberAndPrice } from '@stamhoofd/structures';
import { UitpasRegistration, UitpasRegistrationStatus } from '@stamhoofd/structures/webshops/UitpasRegistration.js';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import OrderItemUitpasStatus from './OrderItemUitpasStatus.vue';

const product = Product.create({ name: 'Voorstelling' });

function getLines(uitpasNumbers: string[], registrations: { uitpasNumber: string; status: UitpasRegistrationStatus; productId?: string }[]) {
    const { container } = render(OrderItemUitpasStatus, {
        props: {
            cartItem: CartItem.create({
                product,
                productPrice: product.prices[0],
                uitpasNumbers: uitpasNumbers.map(uitpasNumber => UitpasNumberAndPrice.create({ uitpasNumber, price: 0 })),
            }),
            registrations: registrations.map((registration, index) => UitpasRegistration.create({
                id: index.toString(),
                productId: product.id,
                label: 'Voorstelling',
                basePrice: 20_00_00,
                reducedPrice: 4_00_00,
                orderId: 'order',
                orderedAt: new Date(),
                ...registration,
            })),
        },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any } },
    });
    return [...container.querySelectorAll('[data-testid="order-item-uitpas-status"]')].map(e => e.textContent!.trim());
}

test.each([
    { status: UitpasRegistrationStatus.Registered, text: 'Geregistreerd bij UiTPAS' },
    { status: UitpasRegistrationStatus.RegistrationFailed, text: 'Registreren bij UiTPAS mislukt' },
    { status: UitpasRegistrationStatus.CancellationFailed, text: 'Annuleren bij UiTPAS mislukt' },
    { status: UitpasRegistrationStatus.NotLinked, text: 'Niet geregistreerd bij UiTPAS, want er was geen UiTPAS-evenement gekoppeld' },
    { status: UitpasRegistrationStatus.NotRegistered, text: 'Nog niet geregistreerd bij UiTPAS' },
])('shows the status of a single number ($status)', ({ status, text }) => {
    expect(getLines(['0900011354819'], [{ uitpasNumber: '0900011354819', status }])).toEqual([$t(text)]);
});

test('shows which number has which status, without the numbers of other products', () => {
    expect(getLines(['0900011354819', '0900011354829'], [
        { uitpasNumber: '0900011354829', status: UitpasRegistrationStatus.RegistrationFailed },
        { uitpasNumber: '0900011354819', status: UitpasRegistrationStatus.Registered },
        { uitpasNumber: '0900011354819', status: UitpasRegistrationStatus.RegistrationFailed, productId: 'other' },
    ])).toEqual([
        '0900 011 354 819: ' + $t('Geregistreerd bij UiTPAS'),
        '0900 011 354 829: ' + $t('Registreren bij UiTPAS mislukt'),
    ]);
});
