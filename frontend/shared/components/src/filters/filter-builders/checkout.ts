import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import type { Product, RecordCategory, Webshop, WrapperFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { createProductPricesRelationFetcher, createProductsRelationFetcher } from '../relation-fetchers/products';
import { RelationFilterBuilder } from '../RelationUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { getFilterBuilderGroupsForRecordCategories } from './record-categories';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import { getFilterBuildersForOptionMenus } from './option-menus';

/** Filters on articles by their id, so a renamed article is still found. The marker of the wrapper is the article. */
export function getProductFilterBuilder(products: Product[], wrapper: WrapperFilter) {
    const relationFetcher = createProductsRelationFetcher(products);
    return new RelationFilterBuilder<string>({
        name: $t('%Sc'),
        icon: 'basket',
        key: 'id',
        wrapper,
        // Without articles, such as with a preview of a webshop, it still shows a filter that was made before, such as that of an email
        allowCreation: products.length > 0,
        relationFetcher,
        getLoadedOption: (id) => {
            const product = products.find(product => product.id === id);
            return product ? relationFetcher.resultsToOptions([product])[0] : null;
        },
        viewProperties: { emptyText: $t('%aFr') },
    });
}

/** Filters on the prices of articles by their id. Null when no article has several prices. */
export function getProductPriceFilterBuilder(products: Product[], wrapper: WrapperFilter) {
    const prices = products.filter(product => product.prices.length > 1).flatMap(product => product.prices.map(price => ({ id: price.id, product, price })));
    if (!prices.length) {
        return null;
    }
    const relationFetcher = createProductPricesRelationFetcher(prices);
    return new RelationFilterBuilder<string>({
        name: $t('%62'),
        icon: 'label',
        key: 'id',
        wrapper,
        relationFetcher,
        getLoadedOption: (id) => {
            const price = prices.find(price => price.id === id);
            return price ? relationFetcher.resultsToOptions([price])[0] : null;
        },
    });
}

export function getCartFilterBuilder(webshop: Webshop) {
    return new GroupUIFilterBuilder({
        name: $t('%1DQ'),
        icon: 'links',
        description: $t('%aGa'),
        builders: [
            new NumberFilterBuilder({
                name: $t('%17T'),
                icon: 'basket',
                type: NumberFilterFormat.Number,
                key: 'amount',
            }),
            getProductFilterBuilder(webshop.products, { product: FilterWrapperMarker }),
            ...webshop.products.filter(product => product.prices.length > 1 || product.optionMenus.length > 0 || product.customFields.length > 0).map((product) => {
                const filters = [];

                if (product.prices.length > 1) {
                    filters.push(new MultipleChoiceFilterBuilder({
                        name: $t('%61'),
                        icon: 'bill',
                        options: product.prices.map((price) => {
                            return new MultipleChoiceUIFilterOption(price.name.toString(), price.id);
                        }),
                        wrapper: {
                            productPrice: {
                                id: {
                                    $in: FilterWrapperMarker,
                                },
                            },
                        },
                    }));
                }

                if (product.optionMenus.length > 0) {
                    filters.push(...getFilterBuildersForOptionMenus(product.optionMenus));
                }

                if (product.customFields.length > 0) {
                    for (const customField of product.customFields) {
                        filters.push(new StringFilterBuilder({
                            name: customField.name.toString(),
                            icon: 'text-style',
                            key: 'answer',
                            wrapper: {
                                fieldAnswers: {
                                    $and: [
                                        {
                                            field: {
                                                id: customField.id,
                                            },
                                        },
                                        FilterWrapperMarker,
                                    ],
                                },
                            },
                        }));
                    }
                }

                return new GroupUIFilterBuilder({
                    name: product.name.toString(),
                    icon: 'links',
                    builders: filters,
                    wrapper: {
                        $and: [
                            {
                                product: {

                                    id: product.id,
                                },
                            },
                            FilterWrapperMarker,
                        ],
                    },
                });
            }),
        ],
        wrapper: {
            items: {
                $elemMatch: FilterWrapperMarker,
            },
        },
    });
}

export function useCheckoutInMemoryFilterBuilders() {
    return (webshop: Webshop, categories: RecordCategory[]) => {
        const all: UIFilterBuilders = [];

        if (webshop.meta.checkoutMethods.length > 1) {
            all.push(
                new MultipleChoiceFilterBuilder({
                    name: $t('%1Mf'),
                    icon: 'box',
                    options: webshop.meta.checkoutMethods.map((method) => {
                        return new MultipleChoiceUIFilterOption(method.typeName + ': ' + method.name, method.id);
                    }),
                    wrapper: {
                        checkoutMethod: {
                            id: {
                                $in: FilterWrapperMarker,
                            },
                        },
                    },
                }),
            );
        }

        const root = new GroupUIFilterBuilder({
            icon: 'category',
            builderGroups: [
                { builders: all },
                ...getFilterBuilderGroupsForRecordCategories(categories),
                { title: $t('%HQ'), builders: [getCartFilterBuilder(webshop)] },
            ],
        });
        return [root, ...root.builders];
    };
}
