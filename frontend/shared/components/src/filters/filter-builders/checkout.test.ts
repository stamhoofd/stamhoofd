import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Option, OptionMenu, Product, ProductPrice, RecordCategory, RecordSettings, RecordType, TranslatedString, Webshop, WebshopField } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { openInFilterSheet } from '../../../tests/helpers/openFilterSheet';
import { GroupUIFilter, GroupUIFilterBuilder } from '../GroupUIFilter';
import type { RelationFilterBuilder } from '../RelationUIFilter';
import RelationUIFilterSheetView from '../RelationUIFilterSheetView.vue';
import type { UIFilter } from '../UIFilter';
import { UnknownUIFilter } from '../UnknownUIFilter';
import { getCartFilterBuilder, useCheckoutInMemoryFilterBuilders } from './checkout';

function containsUnknownFilter(filter: UIFilter): boolean {
    if (filter instanceof UnknownUIFilter) {
        return true;
    }
    return filter instanceof GroupUIFilter && filter.filters.some(f => containsUnknownFilter(f));
}

describe('getCartFilterBuilder', () => {
    const small = ProductPrice.create({ name: TranslatedString.create('Klein') });
    const large = ProductPrice.create({ name: TranslatedString.create('Groot') });
    const chocolate = Option.create({ name: TranslatedString.create('Chocolade') });
    const topping = OptionMenu.create({ name: TranslatedString.create('Topping'), options: [chocolate, Option.create({ name: TranslatedString.create('Suiker') })] });
    const remark = WebshopField.create({ name: TranslatedString.create('Opmerking') });
    const product = Product.create({ name: TranslatedString.create('Wafels'), prices: [small, large], optionMenus: [topping], customFields: [remark] });
    const webshop = Webshop.create({ products: [product] });
    const builder = getCartFilterBuilder(webshop);
    const productGroupBuilder = builder.builders.find(b => b.name === 'Wafels');
    const amountBuilder = builder.builders[0];

    const priceFilter = { productPrice: { id: { $in: [small.id] } } };
    const toppingFilter = { options: { $elemMatch: { optionMenu: { id: topping.id }, option: { id: { $in: [chocolate.id] } } } } };

    test.each<[string, StamhoofdFilter]>([
        ['one condition', priceFilter],
        ['two conditions', { $and: [priceFilter, toppingFilter] }],
        ['a free input field that equals a value', { fieldAnswers: { $and: [{ field: { id: remark.id } }, { answer: { $eq: 'Zonder suiker' } }] } }],
        ['a free input field that contains a value', { fieldAnswers: { $and: [{ field: { id: remark.id } }, { answer: { $contains: 'suiker' } }] } }],
    ])('reads a product filter with %s back as the product group', (_, conditions) => {
        const filter = { items: { $elemMatch: { $and: [{ product: { id: product.id } }, conditions] } } };

        const uiFilter = builder.fromFilter(filter) as GroupUIFilter;

        expect(containsUnknownFilter(uiFilter)).toBe(false);
        expect(uiFilter.filters).toHaveLength(1);
        expect(uiFilter.filters[0].builder).toBe(productGroupBuilder);
        expect(uiFilter.build()).toEqual(filter);
    });

    test('reads a product filter next to another cart filter back as both filters', () => {
        const productFilter = { $and: [{ product: { id: product.id } }, priceFilter] };
        const filter = { items: { $elemMatch: { $and: [productFilter, { amount: { $gte: 2 } }] } } };

        const uiFilter = builder.fromFilter(filter) as GroupUIFilter;

        expect(containsUnknownFilter(uiFilter)).toBe(false);
        expect(uiFilter.filters).toHaveLength(2);
        expect(uiFilter.filters[0].builder).toBe(productGroupBuilder);
        expect(uiFilter.filters[1].builder).toBe(amountBuilder);
        expect(uiFilter.build()).toEqual(filter);
    });

    test('says that a webshop without articles has no articles, instead of no results', async () => {
        const artikel = getCartFilterBuilder(Webshop.create({ products: [] })).builders.find(b => b.name === 'Artikel') as RelationFilterBuilder<string>;
        const filter = artikel.create();

        // A test renders the view right away, without loading it asynchronously
        // eslint-disable-next-line stamhoofd/async-component-with-properties
        await openInFilterSheet(new ComponentWithProperties(RelationUIFilterSheetView, { filter, saveHandler: () => {}, ...filter.viewProperties }));

        await expect.element(page.getByRole('status')).toHaveTextContent('Deze webshop heeft nog geen artikels');
        await expect.element(page.getByText('Geen resultaten')).not.toBeInTheDocument();
    });
});

describe('useCheckoutInMemoryFilterBuilders', () => {
    test('the questionnaires are groups just before the advanced filters, which come last', () => {
        const questionnaire = RecordCategory.create({
            name: TranslatedString.create('Allergieën'),
            records: [RecordSettings.create({ name: TranslatedString.create('Allergisch'), type: RecordType.Checkbox })],
        });
        const [root] = useCheckoutInMemoryFilterBuilders()(Webshop.create({}), [questionnaire]);
        if (!(root instanceof GroupUIFilterBuilder)) {
            throw new Error('Expected a filter group');
        }

        expect(root.creatableBuilderGroups.slice(-2).map(group => group.title)).toEqual(['Allergieën', $t('%HQ')]);
    });
});
