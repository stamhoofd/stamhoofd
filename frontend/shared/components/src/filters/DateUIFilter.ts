import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { StamhoofdFilter, WrapperFilter } from '@stamhoofd/structures';
import { isEqualFilter, unwrapFilterByPath } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import type { StyledDescriptionChoice, UIFilterBuilder, UIFilterSheetHandlers, UIFilterUnwrapper, UIFilterWrapper } from './UIFilter';
import { UIFilter, unwrapFilterForBuilder } from './UIFilter';
import { UIDateFilterMode } from './DateUIFilterTypes';

export { UIDateFilterMode } from './DateUIFilterTypes';

function getBeginningOfDay(date: Date): Date {
    return Formatter.luxon(date).startOf('day').toJSDate();
}

function getEndOfDay(date: Date): Date {
    return Formatter.luxon(date).endOf('day').toJSDate();
}

export type DateFilterOperator = {
    key: string;
    mode: UIDateFilterMode;
    /** Filters on an empty date, without a date to compare with. Only for a nullable builder. */
    empty: boolean;
    label: string;
    short: string;
};

/**
 * The operators of a date filter, in the order of its view and of the operator menu of its pill. A nullable builder
 * also has “Is leeg” and “Is niet leeg”.
 */
export function getDateFilterOperators(nullable: boolean): DateFilterOperator[] {
    return [
        { key: UIDateFilterMode.Equals, mode: UIDateFilterMode.Equals, empty: false, label: $t('%Zoo'), short: $t('op') },
        { key: UIDateFilterMode.NotEquals, mode: UIDateFilterMode.NotEquals, empty: false, label: $t('Niet op'), short: $t('niet op') },
        { key: UIDateFilterMode.GreaterThan, mode: UIDateFilterMode.GreaterThan, empty: false, label: $t('Na'), short: $t('na') },
        { key: UIDateFilterMode.LessThan, mode: UIDateFilterMode.LessThan, empty: false, label: $t('Voor'), short: $t('voor') },
        ...(nullable
            ? [
                    { key: 'Empty', mode: UIDateFilterMode.Equals, empty: true, label: $t('%bj'), short: $t('%bd') },
                    { key: 'NotEmpty', mode: UIDateFilterMode.NotEquals, empty: true, label: $t('%bk'), short: $t('%be') },
                ]
            : []),
    ];
}

/**
 * Whether the operator is a mode, with or without a date. `empty` is true for a nullable filter without a date.
 */
export function isDateFilterOperator(operator: DateFilterOperator, mode: UIDateFilterMode, empty: boolean): boolean {
    return operator.mode === mode && operator.empty === empty;
}

export class DateUIFilter extends UIFilter<DateFilterBuilder> {
    value: Date | null = new Date();
    mode: UIDateFilterMode = UIDateFilterMode.Equals;

    // idea: add possibility to choose time also
    constructor(data: Partial<DateUIFilter>, options: { isInverted?: boolean } = {}) {
        super(data, options);
        Object.assign(this, data);
    }

    doBuild(): StamhoofdFilter | null {
        // A nullable builder allows an empty date: Equals and NotEquals then filter on an empty value
        if (this.value === null && this.mode === UIDateFilterMode.Equals) {
            return { [this.builder.key]: { $eq: null } };
        }
        if (this.value === null && this.mode === UIDateFilterMode.NotEquals) {
            return { $not: { [this.builder.key]: { $eq: null } } };
        }
        // After and before need a date (see setOperator): the backend and the in-memory filter read a comparison with null differently
        if (this.value === null) {
            return null;
        }

        switch (this.mode) {
            case UIDateFilterMode.Equals: return {
                $and: [
                    {
                        [this.builder.key]: {
                            $gte: getBeginningOfDay(this.value),
                        },
                    },
                    {
                        [this.builder.key]: {
                            $lte: getEndOfDay(this.value),
                        },
                    },
                ],
            };

            case UIDateFilterMode.NotEquals: return {
                $or: [
                    {
                        [this.builder.key]: {
                            $lt: getBeginningOfDay(this.value),
                        },
                    },
                    {
                        [this.builder.key]: {
                            $gt: getEndOfDay(this.value),
                        },
                    },
                ],
            };

            case UIDateFilterMode.GreaterThan: return {
                [this.builder.key]: {
                    $gt: getEndOfDay(this.value),
                },
            };

            case UIDateFilterMode.LessThan: return {
                [this.builder.key]: {
                    $lt: getBeginningOfDay(this.value),
                },
            };
        }
    }

    /**
     * Only “Is leeg” and “Is niet leeg” filter without a date: the other operators need one, also on a nullable builder.
     */
    setOperator(operator: DateFilterOperator) {
        this.mode = operator.mode;
        this.value = operator.empty ? null : (this.value ?? new Date());
    }

    getSheetComponent(handlers: UIFilterSheetHandlers): ComponentWithProperties {
        return AsyncComponent(() => import('./DateUIFilterSheetView.vue'), {
            filter: this,
            ...handlers,
        });
    }

    getCombinationWord(mode: UIDateFilterMode): string {
        switch (mode) {
            case UIDateFilterMode.GreaterThan: return $t('%1Yv');
            case UIDateFilterMode.LessThan: return $t('%1b2');
            case UIDateFilterMode.Equals: return $t('%1G1');
            case UIDateFilterMode.NotEquals: return $t('%bT');
        }
    }

    get combinationWord(): string {
        return this.getCombinationWord(this.mode);
    }

    /**
     * The operator of the filter among `getDateFilterOperators`. Without a date, a nullable filter is “Is leeg” or “Is niet leeg”.
     */
    isOperator(operator: DateFilterOperator): boolean {
        return isDateFilterOperator(operator, this.mode, this.builder.nullable && this.value === null);
    }

    get styledDescription() {
        const operators = getDateFilterOperators(this.builder.nullable);
        const choices: StyledDescriptionChoice[] = operators.map(operator => ({
            id: operator.key,
            text: operator.empty ? operator.short : this.getCombinationWord(operator.mode),
            short: operator.short,
            label: operator.label,
            action: () => this.setOperator(operator),
            isSelected: () => this.isOperator(operator),
        }));

        const selected = operators.find(operator => this.isOperator(operator));
        if (selected?.empty) {
            return [
                {
                    text: this.builder.name,
                    style: '',
                },
                {
                    text: ' ' + selected.short,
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
            }, {
                text: this.value ? Formatter.date(this.value, true) : $t('%1Vu'),
                style: '',
            },
        ];
    }
}

export class DateFilterBuilder implements UIFilterBuilder<DateUIFilter> {
    key = '';
    name = '';
    nullable = false;
    wrapFilter?: UIFilterWrapper | null;
    unwrapFilter?: UIFilterUnwrapper | null;
    wrapper?: WrapperFilter;
    allowCreation?: boolean;
    icon?: string;
    keywords?: string[];

    /**
     * Operator of a new filter.
     */
    defaultMode: UIDateFilterMode;

    constructor(data: { key: string; name: string; icon?: string; keywords?: string[]; nullable?: boolean; defaultMode?: UIDateFilterMode; wrapFilter?: UIFilterWrapper; unwrapFilter?: UIFilterUnwrapper; wrapper?: WrapperFilter; allowCreation?: boolean }) {
        this.key = data.key;
        this.defaultMode = data.defaultMode ?? UIDateFilterMode.GreaterThan;
        this.nullable = data.nullable ?? false;
        this.wrapFilter = data.wrapFilter;
        this.unwrapFilter = data.unwrapFilter;
        this.name = data.name;
        this.icon = data.icon;
        this.keywords = data.keywords;
        this.wrapper = data.wrapper;
        this.allowCreation = data.allowCreation;
    }

    fromFilter(filter: StamhoofdFilter): UIFilter | null {
        const { markerValue: unwrapped, isInverted } = unwrapFilterForBuilder(this, filter);
        if (unwrapped === null || unwrapped === undefined) {
            return null;
        }
        if (!(typeof unwrapped === 'object')) {
            return null;
        }

        const day = this.readDay(unwrapped, '$and', '$gte', '$lte');

        if (day) {
            return new DateUIFilter({
                builder: this,
                value: day,
                mode: UIDateFilterMode.Equals,
            }, { isInverted });
        }

        const notDay = this.readDay(unwrapped, '$or', '$lt', '$gt');

        if (notDay) {
            return new DateUIFilter({
                builder: this,
                value: notDay,
                mode: UIDateFilterMode.NotEquals,
            }, { isInverted });
        }

        const equals = unwrapFilterByPath(unwrapped, [this.key, '$eq']);

        if (equals instanceof Date || (equals === null && this.nullable)) {
            return new DateUIFilter({
                builder: this,
                value: equals,
                mode: UIDateFilterMode.Equals,
            }, { isInverted });
        }

        const notEquals = unwrapFilterByPath(unwrapped, ['$not', this.key, '$eq']);

        if (notEquals instanceof Date || (notEquals === null && this.nullable)) {
            return new DateUIFilter({
                builder: this,
                value: notEquals,
                mode: UIDateFilterMode.NotEquals,
            }, { isInverted });
        }

        const lessThan = unwrapFilterByPath(unwrapped, [this.key, '$lt']);

        if (lessThan instanceof Date) {
            return new DateUIFilter({
                builder: this,
                value: lessThan,
                mode: UIDateFilterMode.LessThan,
            }, { isInverted });
        }

        const greaterThan = unwrapFilterByPath(unwrapped, [this.key, '$gt']);

        if (greaterThan instanceof Date) {
            return new DateUIFilter({
                builder: this,
                value: greaterThan,
                mode: UIDateFilterMode.GreaterThan,
            }, { isInverted });
        }

        return null;
    }

    /**
     * Reads the day that DateUIFilter.doBuild compares with for Equals and NotEquals:
     * a start and end of the same day, combined with $and or $or.
     */
    private readDay(filter: StamhoofdFilter, combinator: '$and' | '$or', startOperator: '$gte' | '$lt', endOperator: '$lte' | '$gt'): Date | null {
        const start = unwrapFilterByPath(filter, [combinator, 0, this.key, startOperator]);
        if (!(start instanceof Date)) {
            return null;
        }

        const day = {
            [combinator]: [
                { [this.key]: { [startOperator]: getBeginningOfDay(start) } },
                { [this.key]: { [endOperator]: getEndOfDay(start) } },
            ],
        };
        return isEqualFilter(filter, day) ? start : null;
    }

    create(options: { isInverted?: boolean } = {}): DateUIFilter {
        return new DateUIFilter({
            builder: this,
            value: new Date(),
            mode: this.defaultMode,
        }, options);
    }
}
