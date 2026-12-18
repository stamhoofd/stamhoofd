import { SimpleError } from '@stamhoofd/common-errors';
import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { PropertyFilter, StamhoofdFilter, StamhoofdNotFilter, WrapperFilter } from '@stamhoofd/structures';
import { isEmptyFilter, unwrapFilter, wrapFilter } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

export type UIFilterWrapper = ((value: StamhoofdFilter) => StamhoofdFilter);
export type UIFilterUnwrapper = ((value: StamhoofdFilter) => StamhoofdFilter | null);

export type UIFilterBuilders = UIFilterBuilder[];

/**
 * Separates `namePrefix` from the rest of the name of a filter builder.
 */
export const filterNamePrefixSeparator = ' → ';
export interface BaseUIFilterBuilder {
    /**
     * Create a new default filter
     */
    name: string;

    /**
     * Hide in creation
     */
    allowCreation?: boolean;

    /**
     * Name of an icon from the icon set (frontend/shared/assets/images/icons), shown next to the filter name.
     */
    icon?: string;

    /**
     * Context shown gray before the name in a filter pill, such as the questionnaire of a question ("Medische fiche").
     * `name` starts with this prefix and `filterNamePrefixSeparator`, so lists and descriptions keep the full name.
     */
    namePrefix?: string;

    wrapper?: WrapperFilter;
    additionalUnwrappers?: WrapperFilter[];

    // More complicated wrapper support:
    wrapFilter?: UIFilterWrapper | null | undefined;
    unwrapFilter?: UIFilterUnwrapper | null | undefined;

    fromFilter(filter: StamhoofdFilter): UIFilter | null;
}

export interface UIFilterBuilder<F extends UIFilter = UIFilter> extends BaseUIFilterBuilder {
    /**
     * Create a new default filter
     */
    create(options?: { isInverted?: boolean }): F;
}

export function unwrapFilterForBuilder(builder: UIFilterBuilder, filter: StamhoofdFilter, allowInverting = false): { match: boolean; markerValue?: StamhoofdFilter | undefined; leftOver?: StamhoofdFilter; isInverted?: boolean } {
    for (const wrapper of [builder.wrapper!, ...(builder.additionalUnwrappers ?? [])].filter(w => !!w) as WrapperFilter[]) {
        const result = unwrapFilter(filter, wrapper);

        if (!result.match && allowInverting) {
            const invertedFilter = UIFilter.invertFilter(filter);

            if (invertedFilter) {
                const invertedResult = unwrapFilter(invertedFilter, wrapper);

                if (invertedResult.match) {
                    return {
                        ...invertedResult,
                        isInverted: true,
                    };
                }
            }
        }

        if (result.match) {
            return result;
        }
    }

    if (builder.unwrapFilter) {
        const r = builder.unwrapFilter(filter);

        if (r === null && allowInverting) {
            const invertedFilter = UIFilter.invertFilter(filter);

            if (invertedFilter) {
                const invertedResult = builder.unwrapFilter(invertedFilter);
                if (invertedResult !== null) {
                    return {
                        match: true,
                        markerValue: invertedResult,
                        isInverted: true,
                    };
                }
            }
        } else {
            return {
                match: true,
                markerValue: r,
            };
        }
    }

    return {
        match: builder.wrapper === undefined && !builder.unwrapFilter,
        markerValue: filter,
    };
}

export type StyledDescriptionChoice = {
    id: string;
    text: string;
    /**
     * Compact form of `text` for small spaces such as filter pills ("≥" instead of "is groter dan of gelijk aan").
     */
    short?: string;
    action: () => void;
    isSelected: () => boolean;
};
export type StyledDescription = { text: string; style: string; choices?: StyledDescriptionChoice[] }[];
export type UiFilterOptions = { isInverted?: boolean };

export type UIFilterSheetHandlers = {
    /** Adds the edited copy of the filter to the table, or replaces the filter that was opened. */
    saveHandler: (filter: UIFilter) => void;
    /** Only for a filter that is already in the table: removes it. */
    deleteHandler?: (() => void) | null;
    /**
     * Only in the filter sheet on a phone, where the table is hidden behind the sheet. Choice filters then save once,
     * with Toepassen, instead of after every change. After Toepassen the editor calls this instead of closing the
     * sheet, to go back to the list of active filters.
     */
    appliedHandler?: (() => Promise<void>) | null;
};

export abstract class UIFilter<Builder extends BaseUIFilterBuilder = BaseUIFilterBuilder> {
    id = uuidv4();
    builder!: Builder;
    isInverted = false;

    constructor(data: Partial<UIFilter<Builder>>, options: UiFilterOptions = {}) {
        Object.assign(this, data);

        if (options.isInverted) {
            this.isInverted = true;
        }
    }

    /**
     * Returns the filter object to pass to the backend or to apply locally
     */
    abstract doBuild(): StamhoofdFilter | null;

    /**
     * Returns the filter object to pass to the backend or to apply locally
     */
    build(): StamhoofdFilter | null {
        const filter = this.buildFilter();

        if (this.isInverted) {
            return UIFilter.invertFilter(filter);
        }

        return filter;
    }

    private buildFilter(): StamhoofdFilter | null {
        const b = this.doBuild();
        if (b !== null && this.builder.wrapFilter) {
            return this.builder.wrapFilter(b);
        }

        if (this.builder.wrapper) {
            return wrapFilter(b, this.builder.wrapper);
        }

        return b;
    }

    static invertFilter(filter: StamhoofdFilter | null) {
        if (filter === null) {
            return null;
        }

        if (typeof filter !== 'object') {
            throw new SimpleError({
                code: 'filter_invert_fail',
                message: $t('%bm'),
            });
        }

        const keys = Object.keys(filter);

        if (keys.length === 1 && keys[0] === '$not') {
            return (filter as StamhoofdNotFilter).$not;
        }

        return {
            $not: filter,
        };
    }

    clone(): UIFilter {
        const f = new (this.constructor as any)();
        Object.assign(f, this);
        f.id = uuidv4();
        return f;
    }

    flatten(): UIFilter | null {
        return this;
    }

    /**
     * Return the Vue component to edit this filter
     */
    abstract getComponent(): ComponentWithProperties;

    /**
     * The view that edits this filter in the compact filter sheet of a table, or null to use UIFilterEditor there.
     * A live editor can call `saveHandler` after every change.
     */
    getSheetComponent(_handlers: UIFilterSheetHandlers): ComponentWithProperties | null {
        return null;
    }

    get description(): string {
        return this.styledDescription.map((s) => {
            if ('choices' in s && s.choices) {
                return s.choices.find(c => c.isSelected())?.text ?? '';
            }
            return s.text;
        }).join(' ');
    }

    abstract get styledDescription(): StyledDescription;
}

/**
 * The operators of a filter, such as “is” and “is niet”: the choices of the second part of its description, which a pill shows as its operator.
 * Empty for a filter without operators.
 */
export function getOperatorChoices(filter: UIFilter): StyledDescriptionChoice[] {
    return filter.styledDescription[1]?.choices ?? [];
}

export function filterToString(filter: StamhoofdFilter, builder: UIFilterBuilder) {
    const uiFilter = builder.fromFilter(filter);
    if (uiFilter) {
        return uiFilter.description;
    }
    return $t('%bn');
}

export function propertyFilterToString(filter: PropertyFilter, builder: UIFilterBuilder) {
    if (filter.enabledWhen === null || isEmptyFilter(filter.enabledWhen)) {
        if (filter.requiredWhen === null) {
            return $t('%14p');
        }
        if (isEmptyFilter(filter.requiredWhen)) {
            return $t('%Qk');
        }

        return $t('%bo') + ' ' + filterToString(filter.requiredWhen, builder) + ' ' + $t('%bp');
    }

    const enabledDescription = filterToString(filter.enabledWhen, builder);

    if (filter.requiredWhen === null) {
        return $t('%bq') + ' ' + enabledDescription + ' ' + $t('%br');
    }

    if (isEmptyFilter(filter.requiredWhen)) {
        return $t('%bq') + ' ' + enabledDescription;
    }

    return $t('%bq') + ' ' + enabledDescription + ' ' + $t('%bs') + ' ' + filterToString(filter.requiredWhen, builder) + ')';
}
