import { ContextMenu } from '@stamhoofd/components/overlays/ContextMenu.ts';
import { PrivateWebshop, Product, ProductPrice, TranslatedString } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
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

    const { emitted } = render(ProductRow, {
        props,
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
    return { present, show, emitted };
}

test('the more button opens the context menu at the button without opening the product', async () => {
    const product = Product.create({ name: TranslatedString.create('Spaghetti'), prices: [ProductPrice.create({ price: 1200 })] });
    const { present, show } = renderRow({ product, webshop: PrivateWebshop.create({ products: [product] }) });

    const button = page.getByLabelText($t('%GZ'));
    await button.click();

    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][0].button).toBe(button.element());
    expect(show.mock.calls[0][0].clickEvent).toBeUndefined();
    expect(present).not.toHaveBeenCalled();
});

test('a right click on the row opens the context menu at the pointer', async () => {
    const product = Product.create({ name: TranslatedString.create('Spaghetti'), prices: [ProductPrice.create({ price: 1200 })] });
    const { show } = renderRow({ product, webshop: PrivateWebshop.create({ products: [product] }) });

    const title = page.getByText('Spaghetti');
    await title.click({ button: 'right' });

    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][0].clickEvent?.target).toBe(title.element());
    expect(show.mock.calls[0][0].button).toBeUndefined();
});

test('a copy has a new name in every language that has one', async () => {
    const name = TranslatedString.create({ [Language.Dutch]: 'Kamp', [Language.French]: 'Camp', [Language.English]: '' });
    const product = Product.create({ name, prices: [ProductPrice.create({ price: 1200 })] });
    const webshop = PrivateWebshop.create({ products: [product] });
    const { show, emitted } = renderRow({ product, webshop });

    await page.getByLabelText($t('%GZ')).click();
    const menu = show.mock.contexts[0] as ContextMenu;
    await menu.items.flat().find(item => item.icon === 'copy')!.action!.call({} as any);

    const [patch] = emitted().patch[0] as [Parameters<PrivateWebshop['patch']>[0]];
    expect(webshop.patch(patch).products[1].name).toEqual(TranslatedString.create({ [Language.Dutch]: 'Kamp2', [Language.French]: 'Camp2' }));
});
