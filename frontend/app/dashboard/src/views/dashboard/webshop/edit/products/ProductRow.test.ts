import { ContextMenu } from '@stamhoofd/components/overlays/ContextMenu.ts';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { PrivateWebshop, Product, ProductPrice, WebshopMetaData } from '@stamhoofd/structures';
import { OrderLimit, OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import ProductRow from './ProductRow.vue';

afterEach(() => {
    vi.restoreAllMocks();
});

function renderRow(props: { product: Product; webshop: PrivateWebshop }) {
    const present = vi.fn().mockResolvedValue(undefined);
    const show = vi.spyOn(ContextMenu.prototype, 'show').mockImplementation(async function (this: ContextMenu) {
        return this;
    });

    let patched = props.webshop;
    render(ProductRow, {
        props: {
            ...props,
            onPatch: (patch: AutoEncoderPatchType<PrivateWebshop>) => {
                patched = patched.patch(patch);
            },
        },
        global: {
            provide: {
                reactive_navigation_present: present,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t ?? ((value: string) => value),
                    formatPrice: (value: number) => String(value),
                    $isMobile: false,
                    $isPhone: false,
                    $isIOS: false,
                    $isAndroid: false,
                } as any,
            },
            directives: {
                tooltip: {},
                longPress: {},
            },
        },
    });
    return { present, show, getPatched: () => patched };
}

async function clickMenuItem(menu: ContextMenu, name: string) {
    await menu.items.flat().find(item => item.name === name)!.action!.call({} as any);
}

test('the more button opens the context menu at the button without opening the product', async () => {
    const product = Product.create({ name: 'Spaghetti', prices: [ProductPrice.create({ price: 1200 })] });
    const { present, show } = renderRow({ product, webshop: PrivateWebshop.create({ products: [product] }) });

    const button = page.getByLabelText($t('%GZ'));
    await button.click();

    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][0].button).toBe(button.element());
    expect(show.mock.calls[0][0].clickEvent).toBeUndefined();
    expect(present).not.toHaveBeenCalled();
});

test('a right click on the row opens the context menu at the pointer', async () => {
    const product = Product.create({ name: 'Spaghetti', prices: [ProductPrice.create({ price: 1200 })] });
    const { show } = renderRow({ product, webshop: PrivateWebshop.create({ products: [product] }) });

    const title = page.getByText('Spaghetti');
    await title.click({ button: 'right' });

    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][0].clickEvent?.target).toBe(title.element());
    expect(show.mock.calls[0][0].button).toBeUndefined();
});

test('a duplicated product counts towards the same maximums', async () => {
    const product = Product.create({ name: 'Concert', prices: [ProductPrice.create({ price: 1200 })] });
    const other = Product.create({ name: 'Debat' });
    const webshop = PrivateWebshop.create({
        products: [product, other],
        meta: WebshopMetaData.create({
            orderLimits: [[product.id], [other.id]].map(productIds => OrderLimit.create({ selection: OrderLimitSelection.create({ productIds }) })),
        }),
    });
    const { show, getPatched } = renderRow({ product, webshop });
    await page.getByLabelText($t('%GZ')).click();
    await clickMenuItem(show.mock.contexts[0] as ContextMenu, $t('%KK'));

    const patched = getPatched();
    const copy = patched.products.find(p => p.id !== product.id && p.id !== other.id)!;
    expect(patched.meta.orderLimits.map(l => l.selection?.productIds)).toEqual([[product.id, copy.id], [other.id]]);
});

test('a duplicated product cannot be combined with the same products', async () => {
    const product = Product.create({ name: 'Concert', prices: [ProductPrice.create({ price: 1200 })] });
    // The setting is stored on the other product
    const other = Product.create({ name: 'Debat', incompatibleProductIds: [product.id] });
    const { show, getPatched } = renderRow({ product, webshop: PrivateWebshop.create({ products: [product, other] }) });
    await page.getByLabelText($t('%GZ')).click();
    await clickMenuItem(show.mock.contexts[0] as ContextMenu, $t('%KK'));

    const patched = getPatched();
    const copy = patched.products.find(p => p.id !== product.id && p.id !== other.id)!;
    expect(patched.getIncompatibleProducts(copy).map(p => p.id)).toEqual([other.id]);
});
