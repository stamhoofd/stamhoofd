import type { RecordAnswer } from '@stamhoofd/structures';
import { Cart, CartItem, Checkout, Customer, Product, ProductPrice, RecordCategory, RecordChooseOneAnswer, RecordChoice, RecordSettings, RecordTextAnswer, RecordType, TranslatedString, Webshop } from '@stamhoofd/structures';
import { CustomerSettings } from '@stamhoofd/structures/webshops/CustomerSettings.js';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import CartItemRow from './CartItemRow.vue';

function renderRow(props: { cartItem: CartItem; cart: Cart; webshop: Webshop; editable?: boolean }) {
    return render(CartItemRow, {
        props,
        global: {
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    $isMobile: false,
                    $context: null,
                    formatPrice: Formatter.price.bind(Formatter),
                    formatDate: Formatter.date.bind(Formatter),
                } as any,
            },
            directives: {
                tooltip: {},
                copyable: {},
            },
        },
    });
}

function renderFirstItem(products: Product[], { editable = false } = {}) {
    const webshop = Webshop.create({ products });
    const checkout = Checkout.create({});
    checkout.cart.addItem(CartItem.createDefault(products[0], checkout.cart, webshop, { admin: false }), false);
    checkout.update(webshop);
    return renderRow({ cartItem: checkout.cart.items[0], cart: checkout.cart, webshop, editable });
}

test('lists the answers of a participant in the order of the questions', async () => {
    const choice = RecordChoice.create({ name: TranslatedString.create('Zwemt zonder hulp') });
    const swimming = RecordSettings.create({ name: TranslatedString.create('Zwemniveau'), type: RecordType.ChooseOne, choices: [choice] });
    const allergies = RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Textarea, required: false });
    const product = Product.create({
        name: TranslatedString.create('Sportkamp'),
        enableCustomer: true,
        customerSettings: CustomerSettings.create({ recordCategory: RecordCategory.create({ name: TranslatedString.create('Extra vragen'), records: [swimming, allergies] }) }),
    });
    const webshop = Webshop.create({ products: [product] });

    // Stored answers can come back in any order
    const cartItem = CartItem.create({
        product,
        productPrice: product.prices[0],
        customer: Customer.create({ firstName: 'Lotte', lastName: 'Peeters' }),
        recordAnswers: new Map<string, RecordAnswer>([
            [allergies.id, RecordTextAnswer.create({ settings: allergies, value: 'Noten' })],
            [swimming.id, RecordChooseOneAnswer.create({ settings: swimming, selectedChoice: choice })],
        ]),
    });

    const screen = renderRow({ cartItem, cart: Cart.create({ items: [cartItem] }), webshop });

    const details = screen.getByTestId('participant-details').element().textContent ?? '';
    expect(details.indexOf('Zwemniveau')).toBeGreaterThanOrEqual(0);
    expect(details.indexOf('Zwemniveau')).toBeLessThan(details.indexOf('Allergieën'));
});

test('hides the price of an item in a webshop where everything is free', () => {
    const screen = renderFirstItem([Product.create({ name: TranslatedString.create('Inschrijving'), prices: [ProductPrice.create({ price: 0 })] })]);
    expect(screen.container.querySelector('.price')).toBeNull();
});

test('shows the price of a free item when the webshop also sells paid items', () => {
    const screen = renderFirstItem([
        Product.create({ name: TranslatedString.create('Inschrijving'), prices: [ProductPrice.create({ price: 0 })] }),
        Product.create({ name: TranslatedString.create('T-shirt'), prices: [ProductPrice.create({ price: 1500 })] }),
    ]);
    expect(screen.container.querySelector('.price')).not.toBeNull();
});

test('shows the price of a paid item', () => {
    const screen = renderFirstItem([Product.create({ name: TranslatedString.create('T-shirt'), prices: [ProductPrice.create({ price: 1500 })] })]);
    expect(screen.container.querySelector('.price')?.textContent).toContain('15');
});

function renderEditableItem() {
    return renderFirstItem([Product.create({ name: TranslatedString.create('T-shirt'), prices: [ProductPrice.create({ price: 1500 })] })], { editable: true });
}

// $t is only available once the tests run
function translate(value: string): string {
    return (globalThis as any).$t?.(value) ?? value;
}

test('the delete button of an editable item has an accessible name', async () => {
    const screen = renderEditableItem();

    await screen.getByRole('button', { name: translate('%CJ'), exact: true }).click();
    expect(screen.emitted('delete')).toHaveLength(1);
    expect(screen.emitted('edit')).toBeUndefined();
});

test('an editable item has no button inside another button', () => {
    const screen = renderEditableItem();
    expect(screen.container.querySelectorAll('button').length).toBeGreaterThan(1);
    expect(screen.container.querySelector('button button')).toBeNull();
});

test('Enter on the name of an editable item edits it once', async () => {
    const screen = renderEditableItem();

    const name = screen.getByRole('button', { name: 'T-shirt', exact: true });
    await expect.element(name).toBeVisible();
    (name.element() as HTMLButtonElement).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.emitted('edit')).toHaveLength(1);
});

test.each(['h3', '.price'])('a click on the row of an editable item edits it once (%s)', async (selector) => {
    const screen = renderEditableItem();

    await userEvent.click(screen.container.querySelector(selector)!);
    expect(screen.emitted('edit')).toHaveLength(1);
});

test('the stepper of an editable item changes the amount without editing the item', async () => {
    const screen = renderEditableItem();

    await screen.getByRole('button', { name: translate('Verhogen'), exact: true }).click();
    expect(screen.emitted('amount')).toEqual([[2]]);
    expect(screen.emitted('edit')).toBeUndefined();
});

test('an item that is not editable has no buttons', async () => {
    const screen = renderFirstItem([Product.create({ name: TranslatedString.create('T-shirt'), prices: [ProductPrice.create({ price: 1500 })] })]);

    expect(screen.container.querySelector('button')).toBeNull();
    await userEvent.click(screen.container.querySelector('h3')!);
    expect(screen.emitted('edit')).toBeUndefined();
});
