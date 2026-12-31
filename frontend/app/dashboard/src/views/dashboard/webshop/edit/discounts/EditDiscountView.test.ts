import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import ToastBox from '@stamhoofd/components/overlays/ToastBox.vue';
import { Discount, PrivateWebshop, Product, TranslatedString } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import EditDiscountView from './EditDiscountView.vue';

const missingProductsMessage = 'Voeg eerst een artikel toe aan je webshop. Daarna kan je hier artikels kiezen.';

const buttons = ['Artikel toevoegen', 'Artikelvoorwaarde toevoegen'];

function renderView(webshop: PrivateWebshop) {
    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    const root = new ComponentWithProperties(EditDiscountView, { discount: Discount.create({}), isNew: true, webshop, saveHandler: () => {} });
    const TestApp = defineComponent({
        render: () => [h(ModalStackComponent, { root }), h(ToastBox)],
    });

    render(TestApp, {
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), $isMobile: false, $isPhone: false, $isIOS: false, $isAndroid: false } as any },
            components: { STErrorsDefault, STNavigationBar, Checkbox },
            directives: { tooltip: {} },
        },
    });
}

describe('EditDiscountView', () => {
    test.each(buttons)('%s tells that a webshop without products needs a product first', async (button) => {
        renderView(PrivateWebshop.create({}));

        await page.getByRole('button', { name: button, exact: true }).click();

        await expect.element(page.getByText(missingProductsMessage)).toBeVisible();
    });

    test.each(buttons)('%s opens the editor for a webshop with a product', async (button) => {
        renderView(PrivateWebshop.create({ products: [Product.create({ name: TranslatedString.create('Spaghetti') })] }));

        await page.getByRole('button', { name: button, exact: true }).click();

        await expect.element(page.getByText('Spaghetti'), { timeout: 10_000 }).toBeVisible();
        expect(page.getByText(missingProductsMessage).query()).toBeNull();
    });
});
