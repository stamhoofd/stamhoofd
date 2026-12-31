import { Address, OrderData, PrivateOrder, TranslatedString, WebshopTakeoutMethod } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { expect, test, vi } from 'vitest';
import { getPrivateOrderIndexes } from './ordersIndexedDBSorters';

test('[Regression] the stored location does not depend on the language of the dashboard', ({ onTestFinished }) => {
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const name = TranslatedString.create({ [Language.Dutch]: 'Kerk', [Language.French]: 'Église' });
    const order = PrivateOrder.create({
        number: 1,
        data: OrderData.create({ checkoutMethod: WebshopTakeoutMethod.create({ name, address: Address.createDefault() }) }),
    });
    const withoutLocation = PrivateOrder.create({ number: 2, data: OrderData.create({}) });
    const locations = [Language.Dutch, Language.French].map((language) => {
        vi.stubGlobal('$getLanguage', () => language);
        vi.stubGlobal('$t', () => language);
        return [order, withoutLocation].map(o => getPrivateOrderIndexes(o).location);
    });
    expect(locations).toEqual([['kerk', 'onbekend'], ['kerk', 'onbekend']]);
});
