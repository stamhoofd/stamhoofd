import { DateFilterBuilder } from '#filters/DateUIFilter.ts';
import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import type { RecordCategory } from '@stamhoofd/structures';
import { FilterWrapperMarker, RecordType } from '@stamhoofd/structures';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilter, UIFilterBuilder } from '../UIFilter';
import { filterNamePrefixSeparator } from '../UIFilter';

function getStringRecordIcon(type: RecordType) {
    switch (type) {
        case RecordType.Email:
            return 'email';
        case RecordType.Phone:
            return 'smartphone';
        default:
            return 'text-style';
    }
}

export function getFilterBuildersForRecordCategories(categories: RecordCategory[], prefix = '', options?: { includeNullable?: boolean }) {
    const all: UIFilterBuilder<UIFilter>[] = [];

    for (const category of categories) {
        const allForCategory: UIFilterBuilder<UIFilter>[] = [];
        const categoryPrefix = category.name + filterNamePrefixSeparator;

        for (const record of category.records) {
            switch (record.type) {
                case RecordType.Text:
                case RecordType.Textarea:
                case RecordType.Email:
                case RecordType.Phone:
                {
                    allForCategory.push(
                        new StringFilterBuilder({
                            name: prefix + categoryPrefix + record.name,
                            icon: getStringRecordIcon(record.type),
                            key: 'value',
                            wrapper: {
                                recordAnswers: {
                                    [record.id]: FilterWrapperMarker,
                                },
                            },
                        }),
                    );
                    break;
                }
                case RecordType.Integer:
                case RecordType.Price: {
                    allForCategory.push(
                        new NumberFilterBuilder({
                            name: prefix + categoryPrefix + record.name,
                            icon: record.type === RecordType.Price ? 'card' : 'ol',
                            key: 'value',
                            type: record.type === RecordType.Price ? NumberFilterFormat.Currency : NumberFilterFormat.Number,
                            wrapper: {
                                recordAnswers: {
                                    [record.id]: FilterWrapperMarker,
                                },
                            },
                        }),
                    );
                    break;
                }
                case RecordType.Checkbox: {
                    const extra = options?.includeNullable
                        ? [new MultipleChoiceUIFilterOption($t('%1CJ'), null)]
                        : [];
                    allForCategory.push(
                        new MultipleChoiceFilterBuilder({
                            name: prefix + categoryPrefix + record.name,
                            icon: 'check-box',
                            options: [
                                ...extra,
                                new MultipleChoiceUIFilterOption($t('%BM'), true),
                                new MultipleChoiceUIFilterOption($t('%BN'), false),
                            ],
                            wrapper: {
                                recordAnswers: {
                                    [record.id]: {
                                        selected: { $in: FilterWrapperMarker },
                                    },
                                },
                            },
                        }),
                    );
                    break;
                }
                case RecordType.ChooseOne: {
                    const extra = options?.includeNullable
                        ? [new MultipleChoiceUIFilterOption($t('%1CJ'), null)]
                        : [];

                    allForCategory.push(
                        new MultipleChoiceFilterBuilder({
                            name: prefix + categoryPrefix + record.name,
                            icon: 'radio-list',
                            options: [
                                ...extra,
                                ...record.choices.map(c => new MultipleChoiceUIFilterOption(c.name.toString(), c.id)),
                            ],
                            wrapper: {
                                recordAnswers: {
                                    [record.id]: {
                                        selectedChoice: {
                                            id: {
                                                $in: FilterWrapperMarker,
                                            },
                                        },
                                    },
                                },
                            },
                            additionalUnwrappers: [
                                { recordAnswers: {
                                    [record.id]: {
                                        selectedChoices: {
                                            id: {
                                                $in: FilterWrapperMarker,
                                            },
                                        },
                                    },
                                } },
                            ],
                        }),
                    );
                    break;
                }
                case RecordType.MultipleChoice: {
                    const extra = options?.includeNullable
                        ? [new MultipleChoiceUIFilterOption($t('%1CJ'), null)]
                        : [];

                    allForCategory.push(
                        new MultipleChoiceFilterBuilder({
                            name: prefix + categoryPrefix + record.name,
                            icon: 'check-list',
                            options: [
                                ...extra,
                                ...record.choices.map(c => new MultipleChoiceUIFilterOption(c.name.toString(), c.id)),
                            ],
                            wrapper: {
                                recordAnswers: {
                                    [record.id]: {
                                        selectedChoices: {
                                            id: {
                                                $in: FilterWrapperMarker,
                                            },
                                        },
                                    },
                                },
                            },
                        }),
                    );
                    break;
                }
                case RecordType.Date: {
                    allForCategory.push(
                        new DateFilterBuilder({
                            name: prefix + categoryPrefix + record.name,
                            icon: 'calendar',
                            key: 'dateValue',
                            wrapper: {
                                recordAnswers: {
                                    [record.id]: FilterWrapperMarker,
                                },
                            },
                        }),
                    );
                    break;
                }
            }
        }

        for (const builder of allForCategory) {
            builder.namePrefix = prefix + category.name;
        }

        allForCategory.push(
            ...getFilterBuildersForRecordCategories(category.childCategories, prefix + categoryPrefix, options),
        );

        if (allForCategory.length > 0) {
            all.push(
                new GroupUIFilterBuilder({
                    name: category.name.toString(),
                    icon: 'check-list',
                    builders: allForCategory,
                }),
            );
        }
    }

    return all;
}
