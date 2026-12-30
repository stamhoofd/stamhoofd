import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter, StamhoofdMagicRelationFilter, WrapperFilter } from '@stamhoofd/structures';
import { isMagicRelationFilter, unwrapFilterByPath } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { RelationFetcher } from './RelationFetcher';
import type { RelationFilterOption, RelationUIFilterViewProperties } from './RelationFilterTypes';
export { RelationFetcher, RelationFetcherSubFilter } from './RelationFetcher';
export type { RelationFetcherSubFilterOption } from './RelationFetcher';
export type { RelationFilterOption, RelationUIFilterViewProperties } from './RelationFilterTypes';

import type { UIFilterBuilder, UIFilterSheetHandlers, UIFilterUnwrapper, UIFilterWrapper } from './UIFilter';
import { UIFilter, unwrapFilterForBuilder } from './UIFilter';

type RelationUIFilterViewOptions<T extends string | number | Date | null | boolean> = Pick<RelationUIFilterViewProperties<T>, 'searchEnabled' | 'emptyText'>;

export class RelationUIFilter<T extends string | number | Date | null | boolean> extends UIFilter<RelationFilterBuilder<T>> {
    readonly relationFetcher: RelationFetcher<any, T>;
    readonly viewProperties: RelationUIFilterViewOptions<T> = {};
    name: string = '';
    // The optional type of the magic relation filter.
    type?: string;
    values: RelationFilterOption<T>[] = [];
    defaultOptions: RelationFilterOption<T>[] = [];

    constructor(data: Partial<RelationUIFilter<T>>, options: { isInverted?: boolean } = {}) {
        super(data, options);
        Object.assign(this, data);
    }

    clone(): RelationUIFilter<T> {
        const c = super.clone() as RelationUIFilter<T>;
        // The editor changes this array in place, so a clone needs its own
        c.values = [...this.values];
        return c;
    }

    flatten() {
        if (this.values.length === 0) {
            return null;
        }

        return super.flatten();
    }

    doBuild(): StamhoofdFilter {
        // Only the name and value are stored in the filter, not how the option is shown (description, icon, image or initials)
        const items: StamhoofdMagicRelationFilter[] = this.values.map((value) => {
            const item: StamhoofdMagicRelationFilter = {
                $: '$rel',
                name: value.name,
                value: value.value,
            };

            return item;
        });

        if (this.type && items.length > 0) {
            items[0].type = this.type;
        }

        if (items.length === 1) {
            return {
                [this.builder.key]: items[0],
            };
        }

        return {
            [this.builder.key]: {
                $in: items,
            },
        };
    }

    override getSheetComponent({ saveHandler }: UIFilterSheetHandlers): ComponentWithProperties {
        return AsyncComponent(() => import('./RelationUIFilterSheetView.vue'), {
            ...this.viewProperties,
            filter: this,
            saveHandler,
        });
    }

    get valuesToString() {
        return Formatter.joinLastLimited(this.values.map(v => v.name), {
            separator: ', ',
            lastSeparator: ` ${$t('%GT')} `,
            maxLength: 250,
        });
    }

    get styledDescription() {
        return [
            {
                text: this.builder.name,
                style: '',
            },
            {
                text: '',
                style: '',
                choices: [
                    {
                        id: 'is',
                        text: $t('%1q'),
                        action: () => {
                            this.isInverted = false;
                        },
                        isSelected: () => !this.isInverted,
                    },
                    {
                        id: 'is not',
                        text: $t('%bT'),
                        action: () => {
                            this.isInverted = true;
                        },
                        isSelected: () => this.isInverted,
                    },
                ],
            },
            {
                text: this.valuesToString,
                style: '',
            },
        ];
    }
}

export class RelationFilterBuilder<T extends string | number | Date | null | boolean> implements UIFilterBuilder<RelationUIFilter<T>> {
    readonly key: string;
    readonly name: string;
    readonly wrapFilter?: UIFilterWrapper | null;
    readonly unwrapFilter?: UIFilterUnwrapper | null;
    readonly wrapper?: WrapperFilter;
    private readonly allowCreationOption?: boolean | (() => boolean);
    readonly icon?: string;
    readonly keywords?: string[];
    readonly relationFetcher: RelationFetcher<any, T>;
    private readonly viewProperties: RelationUIFilterViewOptions<T>;
    // The optional type of the magic relation filter.
    readonly type?: string;

    /**
     * Options that should always be shown. For example to filter on objects that have no relation (where the value is null).
     */
    private readonly defaultOptions: RelationFilterOption<T>[];

    /**
     * Finds the option of a value that is already loaded, such as an article of a webshop. A stored filter then shows its
     * current name and image, and a filter that was stored as a list of values without names can still be read.
     */
    readonly getLoadedOption?: (value: T) => RelationFilterOption<T> | null;

    constructor(data: { key: string; name: string; icon?: string; keywords?: string[]; type?: string; wrapFilter?: UIFilterWrapper; unwrapFilter?: UIFilterUnwrapper; wrapper?: WrapperFilter; allowCreation?: boolean | (() => boolean); relationFetcher: RelationFetcher<any, T>; defaultOptions?: RelationFilterOption<T>[]; getLoadedOption?: (value: T) => RelationFilterOption<T> | null; viewProperties?: RelationUIFilterViewOptions<T> }) {
        this.key = data.key;
        this.type = data.type;
        this.wrapFilter = data.wrapFilter;
        this.unwrapFilter = data.unwrapFilter;
        this.wrapper = data.wrapper;
        this.name = data.name;
        this.allowCreationOption = data.allowCreation;
        this.icon = data.icon;
        this.keywords = data.keywords;
        this.relationFetcher = data.relationFetcher;
        this.defaultOptions = data.defaultOptions || [];
        this.getLoadedOption = data.getLoadedOption;
        this.viewProperties = data.viewProperties ?? {};
    }

    /**
     * A function is read every time, so the filter can show up or go away later, such as after `useChoosableOptionCheck`.
     */
    get allowCreation(): boolean | undefined {
        return typeof this.allowCreationOption === 'function' ? this.allowCreationOption() : this.allowCreationOption;
    }

    create(options?: { isInverted?: boolean }): RelationUIFilter<T> {
        return new RelationUIFilter({
            builder: this,
            relationFetcher: this.relationFetcher,
            type: this.type,
            defaultOptions: this.defaultOptions,
            viewProperties: this.viewProperties,
        }, options);
    }

    private getOptionsFromFilter(filter: StamhoofdFilter): null | RelationFilterOption<T>[] {
        const array = Array.isArray(filter) ? filter : [filter];
        if (!array || array.length === 0) {
            return null;
        }

        const values: RelationFilterOption<T>[] = [];

        let type: string | null = null;

        for (const item of array) {
            if (!isMagicRelationFilter(item)) {
                // Only in a list: a single value without a name can be part of another filter
                const option = Array.isArray(filter) ? this.getLoadedOption?.(item as T) : null;
                if (!option) {
                    return null;
                }
                values.push(option);
                continue;
            }

            if (type === null && item.type) {
                type = item.type;
            }

            values.push(this.getLoadedOption?.(item.value as T) ?? {
                name: item.name,
                value: item.value as T,
            });
        }

        if (type !== null || this.type) {
            if (type !== this.type) {
                return null;
            }
        }

        return values;
    }

    fromFilter(filter: StamhoofdFilter): UIFilter | null {
        const { match, markerValue, isInverted } = unwrapFilterForBuilder(this, filter, true);
        if (!match) {
            return null;
        }

        // A wrapper with the marker in an $and list, such as a registration in the current period, returns a list
        const unwrapped = Array.isArray(markerValue) && markerValue.length === 1 ? markerValue[0] : markerValue;
        if (!unwrapped || typeof unwrapped !== 'object') {
            return null;
        }

        {
            const filter = unwrapFilterByPath(unwrapped, [this.key, '$in']);
            if (filter) {
                const options = this.getOptionsFromFilter(filter);
                if (options) {
                    return new RelationUIFilter({
                        builder: this,
                        relationFetcher: this.relationFetcher,
                        values: options,
                        type: this.type,
                        defaultOptions: this.defaultOptions,
                        viewProperties: this.viewProperties,
                    }, { isInverted });
                }
            }
        }

        {
            const filter = unwrapFilterByPath(unwrapped, [this.key]);
            if (filter) {
                const options = this.getOptionsFromFilter(filter);
                if (options) {
                    return new RelationUIFilter({
                        builder: this,
                        relationFetcher: this.relationFetcher,
                        values: options,
                        type: this.type,
                        defaultOptions: this.defaultOptions,
                        viewProperties: this.viewProperties,
                    }, { isInverted });
                }
            }
        }

        return null;
    }
}
