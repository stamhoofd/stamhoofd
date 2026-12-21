import { DateFilterBuilder } from '#filters/DateUIFilter.ts';
import { NumberFilterFormat } from '#filters/NumberFilterFormat.ts';
import type { RecordCategory, RecordSettings, StamhoofdFilter, WrapperFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, RecordType, wrapFilter } from '@stamhoofd/structures';
import { GroupUIFilterBuilder } from '../GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '../MultipleChoiceUIFilter';
import { NumberFilterBuilder } from '../NumberUIFilter';
import { StringFilterBuilder } from '../StringUIFilter';
import type { UIFilter, UIFilterBuilder } from '../UIFilter';
import type { UIFilterBuilderGroup } from '../UIFilterBuilderGroup';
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

type RecordCategoryFilterOptions = {
    /** Adds a “Niet ingevuld” option to the choice filters. */
    includeNullable?: boolean;
    /** Where the answers are, such as `{ details: FilterWrapperMarker }` for the details of a member. */
    wrapper?: WrapperFilter;
};

/**
 * The questions of the questionnaires as one group of filters per questionnaire, titled with its name, in the order of
 * the questionnaires. The questions of a subcategory follow the questions of their questionnaire, with the name of the
 * subcategory before them. A questionnaire without questions to filter on gets no group.
 *
 * With a wrapper, a last group without a title reads filters from before the questionnaires were groups, such as in a
 * link: then the questions were inside one relation “Vragenlijsten” with that wrapper. That relation can't be added.
 * Its group comes after the questionnaires, so a filter on one question reads as that question.
 */
export function getFilterBuilderGroupsForRecordCategories(categories: RecordCategory[], options: RecordCategoryFilterOptions = {}): UIFilterBuilderGroup[] {
    const groups: UIFilterBuilderGroup[] = categories
        .map(category => ({
            title: category.name.toString(),
            builders: getFilterBuildersForRecordCategory(category, category.name.toString(), options),
        }))
        .filter(group => group.builders.length > 0);

    if (options.wrapper && groups.length > 0) {
        groups.push({
            builders: [
                new GroupUIFilterBuilder({
                    name: $t('%8i'),
                    icon: 'links',
                    allowCreation: false,
                    builderGroups: getFilterBuilderGroupsForRecordCategories(categories, { includeNullable: options.includeNullable }),
                    wrapper: options.wrapper,
                }),
            ],
        });
    }
    return groups;
}

/**
 * The questions of a category and of its subcategories. `namePrefix` is the name of the category, after the name of
 * its questionnaire for a subcategory.
 */
function getFilterBuildersForRecordCategory(category: RecordCategory, namePrefix: string, options: RecordCategoryFilterOptions): UIFilterBuilder<UIFilter>[] {
    const builders: UIFilterBuilder<UIFilter>[] = [];
    for (const record of category.records) {
        const builder = getFilterBuilderForRecord(record, namePrefix, options);
        if (builder) {
            builder.namePrefix = namePrefix;
            builders.push(builder);
        }
    }
    for (const child of category.childCategories) {
        builders.push(...getFilterBuildersForRecordCategory(child, namePrefix + filterNamePrefixSeparator + child.name.toString(), options));
    }
    return builders;
}

function getFilterBuilderForRecord(record: RecordSettings, namePrefix: string, options: RecordCategoryFilterOptions): UIFilterBuilder<UIFilter> | null {
    const wrap = (wrapper: WrapperFilter): WrapperFilter => options.wrapper ? wrapFilter(wrapper as StamhoofdFilter, options.wrapper) as WrapperFilter : wrapper;

    switch (record.type) {
        case RecordType.Text:
        case RecordType.Textarea:
        case RecordType.Email:
        case RecordType.Phone:
        {
            return new StringFilterBuilder({
                name: namePrefix + filterNamePrefixSeparator + record.name,
                icon: getStringRecordIcon(record.type),
                key: 'value',
                wrapper: wrap({
                    recordAnswers: {
                        [record.id]: FilterWrapperMarker,
                    },
                }),
            });
        }
        case RecordType.Integer:
        case RecordType.Price: {
            return new NumberFilterBuilder({
                name: namePrefix + filterNamePrefixSeparator + record.name,
                icon: record.type === RecordType.Price ? 'card' : 'ol',
                key: 'value',
                type: record.type === RecordType.Price ? NumberFilterFormat.Currency : NumberFilterFormat.Number,
                wrapper: wrap({
                    recordAnswers: {
                        [record.id]: FilterWrapperMarker,
                    },
                }),
            });
        }
        case RecordType.Checkbox: {
            const extra = options.includeNullable
                ? [new MultipleChoiceUIFilterOption($t('%1CJ'), null)]
                : [];
            return new MultipleChoiceFilterBuilder({
                name: namePrefix + filterNamePrefixSeparator + record.name,
                icon: 'check-box',
                options: [
                    ...extra,
                    new MultipleChoiceUIFilterOption($t('%BM'), true),
                    new MultipleChoiceUIFilterOption($t('%BN'), false),
                ],
                wrapper: wrap({
                    recordAnswers: {
                        [record.id]: {
                            selected: { $in: FilterWrapperMarker },
                        },
                    },
                }),
            });
        }
        case RecordType.ChooseOne: {
            const extra = options.includeNullable
                ? [new MultipleChoiceUIFilterOption($t('%1CJ'), null)]
                : [];

            return new MultipleChoiceFilterBuilder({
                name: namePrefix + filterNamePrefixSeparator + record.name,
                icon: 'radio-list',
                options: [
                    ...extra,
                    ...record.choices.map(c => new MultipleChoiceUIFilterOption(c.name.toString(), c.id)),
                ],
                wrapper: wrap({
                    recordAnswers: {
                        [record.id]: {
                            selectedChoice: {
                                id: {
                                    $in: FilterWrapperMarker,
                                },
                            },
                        },
                    },
                }),
                additionalUnwrappers: [
                    wrap({ recordAnswers: {
                        [record.id]: {
                            selectedChoices: {
                                id: {
                                    $in: FilterWrapperMarker,
                                },
                            },
                        },
                    } }),
                ],
            });
        }
        case RecordType.MultipleChoice: {
            const extra = options.includeNullable
                ? [new MultipleChoiceUIFilterOption($t('%1CJ'), null)]
                : [];

            return new MultipleChoiceFilterBuilder({
                name: namePrefix + filterNamePrefixSeparator + record.name,
                icon: 'check-list',
                options: [
                    ...extra,
                    ...record.choices.map(c => new MultipleChoiceUIFilterOption(c.name.toString(), c.id)),
                ],
                wrapper: wrap({
                    recordAnswers: {
                        [record.id]: {
                            selectedChoices: {
                                id: {
                                    $in: FilterWrapperMarker,
                                },
                            },
                        },
                    },
                }),
            });
        }
        case RecordType.Date: {
            return new DateFilterBuilder({
                name: namePrefix + filterNamePrefixSeparator + record.name,
                icon: 'calendar',
                key: 'dateValue',
                wrapper: wrap({
                    recordAnswers: {
                        [record.id]: FilterWrapperMarker,
                    },
                }),
            });
        }
    }
    return null;
}
