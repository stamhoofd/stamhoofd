import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { StamhoofdFilter, WrapperFilter } from '@stamhoofd/structures';
import { FilterWrapperMarker, unwrapFilter, unwrapFilterByPath } from '@stamhoofd/structures';

import { getSharedOperatorLabels } from './FilterOperatorLabels';
import { StringFilterMode, stringFilterModeIgnoresValue } from './StringFilterMode';
import type { StyledDescriptionChoice, UIFilterBuilder, UIFilterUnwrapper, UIFilterWrapper, UIFilterSheetHandlers } from './UIFilter';
import { UIFilter, unwrapFilterForBuilder } from './UIFilter';

export { StringFilterMode } from './StringFilterMode';

export type StringFilterOperator = { mode: StringFilterMode; label: string; short: string };

/**
 * The operators of a text filter, in the order of its view and of the operator menu of its pill.
 */
export function getStringFilterOperators(): StringFilterOperator[] {
    const shared = getSharedOperatorLabels();
    return [
        { mode: StringFilterMode.Contains, label: $t('Bevat'), short: $t('%bb') },
        { mode: StringFilterMode.NotContains, label: $t('Bevat niet'), short: $t('%bc') },
        { mode: StringFilterMode.Equals, label: shared.equals, short: $t('%1G1') },
        { mode: StringFilterMode.NotEquals, label: shared.notEquals, short: $t('%bT') },
        { mode: StringFilterMode.Empty, label: $t('%bj'), short: $t('%bd') },
        { mode: StringFilterMode.NotEmpty, label: $t('%bk'), short: $t('%be') },
    ];
}

export class StringUIFilter extends UIFilter<StringFilterBuilder> {
    value = '';
    mode: StringFilterMode = StringFilterMode.Equals;

    constructor(data: Partial<StringUIFilter>, options: { isInverted?: boolean } = {}) {
        super(data, options);
        Object.assign(this, data);
    }

    doBuild(): StamhoofdFilter {
        switch (this.mode) {
            case StringFilterMode.Contains: return {
                [this.builder.key]: {
                    $contains: this.value,
                },
            };

            case StringFilterMode.NotContains: return {
                $not: {
                    [this.builder.key]: {
                        $contains: this.value,
                    },
                },
            };

            case StringFilterMode.Equals: return {
                [this.builder.key]: {
                    $eq: this.value,
                },
            };

            case StringFilterMode.NotEquals: return {
                $not: {
                    [this.builder.key]: {
                        $eq: this.value,
                    },
                },
            };

            case StringFilterMode.Empty: return {
                $or: [
                    {
                        [this.builder.key]: {
                            $eq: '',
                        },
                    },
                    {
                        [this.builder.key]: {
                            $eq: null,
                        },
                    },
                ],
            };

            case StringFilterMode.NotEmpty: return {
                $not: {
                    $or: [
                        {
                            [this.builder.key]: {
                                $eq: '',
                            },
                        },
                        {
                            [this.builder.key]: {
                                $eq: null,
                            },
                        },
                    ],
                },
            };
        }
    }

    flatten() {
        if (this.mode === StringFilterMode.Equals && this.value === '') {
            this.mode = StringFilterMode.Empty;
        }
        if (this.mode === StringFilterMode.NotEquals && this.value === '') {
            this.mode = StringFilterMode.NotEmpty;
        }
        if (this.mode === StringFilterMode.Contains && this.value === '') {
            return null;
        }
        if (this.mode === StringFilterMode.NotContains && this.value === '') {
            return null;
        }

        return super.flatten();
    }

    getSheetComponent(handlers: UIFilterSheetHandlers): ComponentWithProperties {
        return AsyncComponent(() => import('./StringUIFilterSheetView.vue'), {
            filter: this,
            ...handlers,
        });
    }

    get combinationWord(): string {
        return this.createCominationWord(this.mode);
    }

    get ignoreValue(): boolean {
        return stringFilterModeIgnoresValue(this.mode);
    }

    get styledDescription() {
        const choices: StyledDescriptionChoice[] = getStringFilterOperators().map(({ mode, label, short }) => ({
            id: mode,
            text: this.createCominationWord(mode),
            short,
            label,
            action: () => this.mode = mode,
            isSelected: () => this.mode === mode,
        }));

        if (this.ignoreValue) {
            return [
                {
                    text: this.builder.name,
                    style: '',
                },
                {
                    text: ' ' + this.combinationWord,
                    style: 'gray',
                    choices,
                },
            ];
        }

        return [
            {
                text: this.builder.name,
                style: '',
            },
            {
                text: ' ' + this.combinationWord + ' ',
                style: 'gray',
                choices,
            },
            {
                text: this.value,
                style: '',
            },
        ];
    }

    private createCominationWord(mode: StringFilterMode) {
        switch (mode) {
            case StringFilterMode.Contains: return $t('%bb');
            case StringFilterMode.NotContains: return $t('%bc');
            case StringFilterMode.Equals: return $t('%bG');
            case StringFilterMode.NotEquals: return $t('%bH');
            case StringFilterMode.Empty: return $t('%bd');
            case StringFilterMode.NotEmpty: return $t('%be');
        }
    }
}

export class StringFilterBuilder implements UIFilterBuilder<StringUIFilter> {
    key = '';
    name = '';
    wrapFilter?: UIFilterWrapper | null;
    unwrapFilter?: UIFilterUnwrapper | null;
    wrapper?: WrapperFilter;
    allowCreation?: boolean;
    icon?: string;
    keywords?: string[];

    /**
     * Operator of a new filter.
     */
    defaultMode: StringFilterMode;

    constructor(data: { key: string; name: string; icon?: string; keywords?: string[]; defaultMode?: StringFilterMode; wrapFilter?: UIFilterWrapper; unwrapFilter?: UIFilterUnwrapper; wrapper?: WrapperFilter; allowCreation?: boolean }) {
        this.key = data.key;
        this.defaultMode = data.defaultMode ?? StringFilterMode.Contains;
        this.wrapFilter = data.wrapFilter;
        this.unwrapFilter = data.unwrapFilter;
        this.wrapper = data.wrapper;
        this.name = data.name;
        this.allowCreation = data.allowCreation;
        this.icon = data.icon;
        this.keywords = data.keywords;
    }

    fromFilter(filter: StamhoofdFilter): UIFilter | null {
        const { markerValue, isInverted, match } = unwrapFilterForBuilder(this, filter);

        // A wrapper with the marker in an $and list, such as a free input field of a product, returns a list
        const unwrapped = Array.isArray(markerValue) && markerValue.length === 1 ? markerValue[0] : markerValue;

        if (!match || !unwrapped) {
            return null;
        }

        const direcltyEqual = unwrapFilter(unwrapped, {
            [this.key]: FilterWrapperMarker,
        });

        if (direcltyEqual.match && typeof direcltyEqual.markerValue === 'string') {
            return new StringUIFilter({
                builder: this,
                value: direcltyEqual.markerValue,
                mode: StringFilterMode.Equals,
            }, { isInverted });
        }

        if (typeof unwrapped === 'string') {
            return new StringUIFilter({
                builder: this,
                value: unwrapped,
                mode: StringFilterMode.Equals,
            }, { isInverted });
        }

        if (!(typeof unwrapped === 'object')) {
            return null;
        }

        const contains = unwrapFilterByPath(unwrapped, [this.key, '$contains']);

        if (contains && typeof contains === 'string') {
            return new StringUIFilter({
                builder: this,
                value: contains,
                mode: StringFilterMode.Contains,
            }, { isInverted });
        }

        const notContains = unwrapFilterByPath(unwrapped, ['$not', this.key, '$contains']);

        if (notContains && typeof notContains === 'string') {
            return new StringUIFilter({
                builder: this,
                value: notContains,
                mode: StringFilterMode.NotContains,
            }, { isInverted });
        }

        const equals = unwrapFilterByPath(unwrapped, [this.key, '$eq']);

        if (equals && typeof equals === 'string') {
            return new StringUIFilter({
                builder: this,
                value: equals,
                mode: StringFilterMode.Equals,
            }, { isInverted });
        }

        const notEquals = unwrapFilterByPath(unwrapped, ['$not', this.key, '$eq']);

        if (notEquals && typeof notEquals === 'string') {
            return new StringUIFilter({
                builder: this,
                value: notEquals,
                mode: StringFilterMode.NotEquals,
            }, { isInverted });
        }

        const empty = unwrapFilterByPath(unwrapped, ['$or', 0, this.key, '$eq']);

        if (empty === '') {
            return new StringUIFilter({
                builder: this,
                value: '',
                mode: StringFilterMode.Empty,
            }, { isInverted });
        }

        const notEmpty = unwrapFilterByPath(unwrapped, ['$not', '$or', 0, this.key, '$eq']);

        if (notEmpty === '') {
            return new StringUIFilter({
                builder: this,
                value: '',
                mode: StringFilterMode.NotEmpty,
            }, { isInverted });
        }

        return null;
    }

    create(options: { isInverted?: boolean } = {}): StringUIFilter {
        return new StringUIFilter({
            builder: this,
            value: '',
            mode: this.defaultMode,
        }, options);
    }
}
