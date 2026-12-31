import { Cart, CartItem, Checkout, Product, ProductPrice, RecordCategory, SeatingPlan, TranslatedString, Webshop, WebshopMetaData, WebshopOrderMode } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { expect, test, vi } from 'vitest';
import type { CheckoutManager } from '../../classes/CheckoutManager';
import { CheckoutStepsManager } from './CheckoutStepsManager.ts';

test('the urls of the steps do not depend on the language', ({ onTestFinished }) => {
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const seatingPlan = SeatingPlan.create({});
    const product = Product.create({
        name: TranslatedString.create({ [Language.Dutch]: 'Toneel', [Language.French]: 'Théâtre' }),
        prices: [ProductPrice.create({})],
        seatingPlanId: seatingPlan.id,
    });
    const webshop = Webshop.create({
        products: [product],
        meta: WebshopMetaData.create({
            orderMode: WebshopOrderMode.Bulk,
            seatingPlans: [seatingPlan],
            recordCategories: [RecordCategory.create({ name: TranslatedString.create({ [Language.Dutch]: 'Dieet', [Language.French]: 'Régime' }) })],
        }),
    });
    const checkout = Checkout.create({ cart: Cart.create({ items: [CartItem.create({ product, productPrice: product.prices[0] })] }) });
    const manager = CheckoutStepsManager.for({ checkout, $webshopManager: { webshop, $context: { user: null, isComplete: () => false } } } as unknown as CheckoutManager);
    const getSteps = (language: Language) => {
        vi.stubGlobal('$getLanguage', () => language);
        return manager.getSteps();
    };

    const [dutch, french] = [getSteps(Language.Dutch), getSteps(Language.French)];
    expect(french.map(s => s.title)).toContain('Régime');
    expect(dutch.map(s => s.url)).toContain('/checkout/seats/' + product.id);
    expect(french.map(s => s.url)).toEqual(dutch.map(s => s.url));
});
