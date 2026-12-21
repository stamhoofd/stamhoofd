import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import type { RecordCategory, Webshop } from '@stamhoofd/structures';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import type { UIFilterBuilders } from '../UIFilter';
import { getFilterBuildersForRecordCategories } from './record-categories';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import { getFilterBuildersForOptionMenus } from './option-menus';

export function getCartFilterBuilder(webshop: Webshop) {
    return new GroupUIFilterBuilder({
        name: $t('%1DQ'),
        icon: 'links',
        description: $t('Op basis van de artikels'),
        builders: [
            new NumberFilterBuilder({
                name: $t('%17T'),
                icon: 'basket',
                type: NumberFilterFormat.Number,
                key: 'amount',
            }),
            new MultipleChoiceFilterBuilder({
                name: $t('%Sc'),
                icon: 'basket',
                options: webshop.products.map((product) => {
                    return new MultipleChoiceUIFilterOption(product.name, product.id);
                }),
                emptyText: $t('Deze webshop heeft nog geen artikels'),
                wrapper: {
                    product: {
                        id: {
                            $in: FilterWrapperMarker,
                        },
                    },
                },
            }),
            ...webshop.products.filter(product => product.prices.length > 1 || product.optionMenus.length > 0 || product.customFields.length > 0).map((product) => {
                const filters = [];

                if (product.prices.length > 1) {
                    filters.push(new MultipleChoiceFilterBuilder({
                        name: $t('%61'),
                        icon: 'receipt',
                        options: product.prices.map((price) => {
                            return new MultipleChoiceUIFilterOption(price.name, price.id);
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
                            name: customField.name,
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
                    name: product.name,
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
                // Relation filters come before the questionnaires: a questionnaire group has no wrapper and would otherwise read their filters first
                { title: $t('%HQ'), builders: [getCartFilterBuilder(webshop)] },
                { title: $t('%8i'), builders: getFilterBuildersForRecordCategories(categories) },
            ],
        });
        return [root, ...root.builders];
    };
}
