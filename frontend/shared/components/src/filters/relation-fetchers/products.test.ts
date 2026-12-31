import { FilterWrapperMarker, LimitedFilteredRequest, Product, ProductDateRange, ProductPrice, ProductType, TranslatedString } from '@stamhoofd/structures';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { page } from 'vitest/browser';
import { openInFilterSheet } from '../../../tests/helpers/openFilterSheet';
import { getProductFilterBuilder, getProductPriceFilterBuilder } from '../filter-builders/checkout';
import type { RelationUIFilter } from '../RelationUIFilter';
import RelationUIFilterSheetView from '../RelationUIFilterSheetView.vue';

function createTicket(name: string, date: string) {
    return Product.create({ name: TranslatedString.create(name), type: ProductType.Ticket, dateRange: ProductDateRange.create({ startDate: new Date(date), endDate: new Date(date) }), prices: [ProductPrice.create({ name: TranslatedString.create('Volwassene') }), ProductPrice.create({ name: TranslatedString.create('Kind') })] });
}

// A date in more than half a year also shows its year
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00Z') });
afterAll(() => {
    vi.useRealTimers();
});

const friday = createTicket('Voorstelling', '2027-03-12T19:00:00Z');
const saturday = createTicket('Voorstelling', '2027-03-13T19:00:00Z');
const drink = Product.create({ name: TranslatedString.create('Drankkaart') });
const products = [friday, saturday, drink];
const builder = getProductFilterBuilder(products, { product: FilterWrapperMarker });

describe('getProductFilterBuilder', () => {
    test('only adds the date to articles with the same name', () => {
        expect(products.map(({ id }) => builder.getLoadedOption!(id)?.name)).toEqual(['Voorstelling (vr 12 mrt, 20:00)', 'Voorstelling (za 13 mrt, 20:00)', 'Drankkaart']);
        expect(getProductPriceFilterBuilder(products, {})!.getLoadedOption!(saturday.prices[1].id)?.name).toBe('Voorstelling (za 13 mrt, 20:00, Kind)');
    });

    test.each([['zaterdag', [saturday]], ['za 13', [saturday]], ['maart', [friday, saturday]], ['drank', [drink]]])('finds articles with “%s”', async (search, expected) => {
        const { results } = await builder.relationFetcher.fetcher.fetch(new LimitedFilteredRequest({ limit: 10, search }));
        expect(results.map(({ id }) => id)).toEqual(expected.map(({ id }) => id));
    });

    test('[Regression] finds an article without typing its accents', async () => {
        const dessert = Product.create({ name: TranslatedString.create('Crème brûlée') });
        const { results } = await getProductFilterBuilder([dessert, drink], { product: FilterWrapperMarker }).relationFetcher.fetcher.fetch(new LimitedFilteredRequest({ limit: 10, search: 'creme bru' }));
        expect(results).toEqual([dessert]);
    });

    test('[Regression] still reads a filter from before articles were a relation, such as in a saved link', () => {
        const filter = builder.fromFilter({ product: { id: { $in: [saturday.id] } } }) as RelationUIFilter<string>;
        expect(filter.values.map(({ value }) => value)).toEqual([saturday.id]);
        expect(builder.fromFilter({ product: { id: { $in: ['unknown'] } } })).toBeNull();
    });

    test('[Regression] lists every article once, also when there are many', async () => {
        const many = Array.from({ length: 25 }, (_, index) => Product.create({ name: TranslatedString.create(`Artikel ${index + 1}`) }));
        const filter = getProductFilterBuilder(many, { product: FilterWrapperMarker }).create();
        // A test renders the view right away, without loading it asynchronously
        // eslint-disable-next-line stamhoofd/async-component-with-properties
        await openInFilterSheet(new ComponentWithProperties(RelationUIFilterSheetView, { filter, saveHandler: () => {}, ...filter.viewProperties }));
        await expect.element(page.getByText('Artikel 25', { exact: true })).toBeInTheDocument();
        // A next page would follow right away
        await new Promise(resolve => setTimeout(resolve, 400));
        expect(page.getByText('Artikel 7', { exact: true }).elements()).toHaveLength(1);
    });
});
