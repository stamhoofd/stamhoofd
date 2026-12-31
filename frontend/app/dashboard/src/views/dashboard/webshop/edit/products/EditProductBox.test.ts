import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Validator } from '@stamhoofd/components/errors/Validator.ts';
import { VueGlobalHelper } from '@stamhoofd/components/VueGlobalHelper.ts';
import type { OptionMenu } from '@stamhoofd/structures';
import { Address, Organization, PrivateWebshop, Product, TranslatedString } from '@stamhoofd/structures';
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
            product: Product.create({ name: TranslatedString.create('Hamburger') }),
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

    expect(optionMenu.name.toString()).toBe('');
    expect(optionMenu.options.map(o => o.name.toString())).toEqual(['']);
});

test.each([
    { country: Country.Belgium, offered: true },
    { country: Country.Netherlands, offered: false },
])('offers the UiTPAS social tariff only to Belgian organizations ($country)', async ({ country, offered }) => {
    render(EditProductBox, {
        props: {
            product: Product.create({ name: TranslatedString.create('Ticket') }),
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
