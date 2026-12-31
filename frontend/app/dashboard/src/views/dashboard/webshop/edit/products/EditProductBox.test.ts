import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Validator } from '@stamhoofd/components/errors/Validator.ts';
import { VueGlobalHelper } from '@stamhoofd/components/VueGlobalHelper.ts';
import type { OptionMenu } from '@stamhoofd/structures';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { Address, Organization, PrivateWebshop, Product } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { App } from 'vue';
import { userEvent } from 'vitest/browser';
import EditProductBox from './EditProductBox.vue';

test('a new choice menu starts without a name for the menu and its first option', async () => {
    const present = vi.fn().mockResolvedValue(undefined);

    render(EditProductBox, {
        props: {
            product: Product.create({ name: 'Hamburger' }),
            webshop: PrivateWebshop.create({}),
            isNew: true,
            errorBox: null,
            validator: new Validator(),
        },
        global: {
            plugins: [{ install: (app: App<Element>) => VueGlobalHelper.setup(app) }],
            provide: {
                $context: { platform: { config: { featureFlags: [] } }, organization: Organization.create({}) },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: present,
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });

    const addButton = [...document.querySelectorAll('button')].find(b => b.textContent?.includes($t('%Tb')));
    await userEvent.click(addButton!);

    await vi.waitFor(() => expect(present).toHaveBeenCalledTimes(1));
    const loader = (present.mock.calls[0][0] as { components: ComponentWithProperties[] }).components[0];
    const view = await (loader.properties.promise as () => Promise<ComponentWithProperties>)();
    const optionMenu = view.properties.optionMenu as OptionMenu;

    expect(optionMenu.name).toBe('');
    expect(optionMenu.options.map(o => o.name)).toEqual(['']);
});

test.each([
    { country: Country.Belgium, offered: true },
    { country: Country.Netherlands, offered: false },
])('offers the UiTPAS social tariff only to Belgian organizations ($country)', async ({ country, offered }) => {
    render(EditProductBox, {
        props: {
            product: Product.create({ name: 'Ticket' }),
            webshop: PrivateWebshop.create({}),
            isNew: true,
            errorBox: null,
            validator: new Validator(),
        },
        global: {
            plugins: [{ install: (app: App<Element>) => VueGlobalHelper.setup(app) }],
            provide: {
                $context: { platform: { config: { featureFlags: [] } }, organization: Organization.create({ address: Address.create({ country }) }) },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });

    // The view is rendered: the button to add a choice menu is always there
    await vi.waitFor(() => expect([...document.querySelectorAll('button')].some(b => b.textContent?.includes($t('%Tb')))).toBe(true));
    expect([...document.querySelectorAll('button')].some(b => b.textContent?.includes($t('%1AJ')))).toBe(offered);
});

test('products that cannot be combined are also removed from the other product', async () => {
    const debate = Product.create({ name: 'Debat' });
    const concert = Product.create({ name: 'Concert', incompatibleProductIds: [debate.id] });
    const tour = Product.create({ name: 'Rondleiding' });
    const present = vi.fn().mockResolvedValue(undefined);
    let webshop = PrivateWebshop.create({ products: [debate, concert, tour] });

    render(EditProductBox, {
        props: {
            'product': debate,
            webshop,
            'isNew': false,
            'errorBox': null,
            'validator': new Validator(),
            'onPatch:webshop': (patch: AutoEncoderPatchType<PrivateWebshop>) => {
                webshop = webshop.patch(patch);
            },
            'onPatch:product': (patch: AutoEncoderPatchType<Product>) => {
                const webshopPatch = PrivateWebshop.patch({});
                webshopPatch.products.addPatch(patch);
                webshop = webshop.patch(webshopPatch);
            },
        },
        global: {
            plugins: [{ install: (app: App<Element>) => VueGlobalHelper.setup(app) }],
            provide: {
                $context: { platform: { config: { featureFlags: [] } }, organization: Organization.create({}) },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: present,
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });

    // The setting of the concert is shown here too
    await userEvent.click(document.querySelector('[data-testid=edit-incompatible-products-button]')!);
    await vi.waitFor(() => expect(present).toHaveBeenCalledTimes(1));
    const loader = (present.mock.calls[0][0] as { components: ComponentWithProperties[] }).components[0];
    const view = await (loader.properties.promise as () => Promise<ComponentWithProperties>)();
    expect(view.properties.initialIds).toEqual([concert.id]);

    (view.properties.saveHandler as (ids: string[]) => void)([tour.id]);
    const getIncompatible = (id: string) => webshop.getIncompatibleProducts(webshop.products.find(p => p.id === id)!).map(p => p.id);
    expect(getIncompatible(debate.id)).toEqual([tour.id]);
    expect(getIncompatible(concert.id)).toEqual([]);
});
