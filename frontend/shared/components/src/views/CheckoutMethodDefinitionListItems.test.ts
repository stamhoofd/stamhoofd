import { Address, OrderData, TranslatedString, WebshopDeliveryMethod, WebshopOnSiteMethod, WebshopTakeoutMethod } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import CheckoutMethodDefinitionListItems from './CheckoutMethodDefinitionListItems.vue';

const address = Address.create({ street: 'Schoolstraat', number: '4', postalCode: '9000', city: 'Gent', country: Country.Belgium });

function getRows(data: OrderData) {
    const { container } = render(CheckoutMethodDefinitionListItems, {
        props: { data },
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any } },
    });
    return [...container.querySelectorAll('.st-definition-list-item')].map(row => [row.querySelector('dt')!.textContent.trim(), row.querySelector('dd')!.textContent.trim()]);
}

test('shows the address of the location for takeout and on site, below its name if it has one', () => {
    for (const method of [WebshopTakeoutMethod, WebshopOnSiteMethod]) {
        const [withName] = getRows(OrderData.create({ checkoutMethod: method.create({ name: TranslatedString.create('Lokaal De Kring'), address }) }));
        expect(withName![0]).toBe('Locatie');
        expect(withName![1]).toMatch(/^Lokaal De Kring.*Schoolstraat 4/s);

        const [withoutName] = getRows(OrderData.create({ checkoutMethod: method.create({ name: TranslatedString.create(''), address }) }));
        expect(withoutName![1]).toMatch(/^Schoolstraat 4/);
    }
});

test('shows the method of a delivery instead of a location', () => {
    const rows = getRows(OrderData.create({ checkoutMethod: WebshopDeliveryMethod.create({ name: TranslatedString.create('Levering aan huis') }) }));

    expect(rows).toEqual([['Leveringsmethode', 'Levering aan huis']]);
});
