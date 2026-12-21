import type { InfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { Image, SortList, StamhoofdFilter } from '@stamhoofd/structures';
import type { ThumbnailInitials } from '../thumbnails/thumbnailInitials';
import type { RelationFilterOption, RelationFetcherSubFilterOption, RelationFetcherContract, RelationFetcherSubFilterContract } from './RelationFilterTypes';

export type { RelationFetcherSubFilterOption } from './RelationFilterTypes';

export class RelationFetcherSubFilter implements RelationFetcherSubFilterContract {
    private readonly getOptions: () => Promise<RelationFetcherSubFilterOption[]> | RelationFetcherSubFilterOption[];
    private options: RelationFetcherSubFilterOption[] | null = null;
    readonly name: string;
    readonly isRequired: boolean;
    readonly findDefaultOption?: (option: RelationFetcherSubFilterOption) => boolean;

    constructor({ name, getOptions, isRequired, findDefaultOption }: {
        /** What the options narrow the list down to, such as “Werkjaar”. */
        name: string;
        getOptions: () => Promise<RelationFetcherSubFilterOption[]> | RelationFetcherSubFilterOption[];
        isRequired?: boolean;
        findDefaultOption?: (option: RelationFetcherSubFilterOption) => boolean; }) {
        this.name = name;
        this.getOptions = getOptions;
        this.findDefaultOption = findDefaultOption;
        this.isRequired = isRequired ?? false;
    }

    get shouldHaveDefaultFilter(): boolean {
        return this.isRequired || this.findDefaultOption !== undefined;
    }

    async loadOptions(): Promise<RelationFetcherSubFilterOption[]> {
        if (this.options !== null) {
            return this.options;
        }
        this.options = await this.getOptions();
        return this.options;
    }

    getDefaultOption(options: RelationFetcherSubFilterOption[]): RelationFetcherSubFilterOption {
        if (this.findDefaultOption) {
            return options.find(this.findDefaultOption) ?? RelationFetcherSubFilter.emptyOption;
        }
        if (this.isRequired) {
            return options[0] ?? RelationFetcherSubFilter.emptyOption;
        }
        return RelationFetcherSubFilter.emptyOption;
    }

    async getAllOptions() {
        const options = await this.loadOptions();
        if (this.isRequired) {
            return options;
        }
        return [RelationFetcherSubFilter.emptyOption, ...options];
    }

    static get emptyOption(): RelationFetcherSubFilterOption {
        return { name: $t('%1cm'), filter: null };
    }
}

export class RelationFetcher<OBJECT extends { id: string }, T extends string | number | Date | null | boolean> implements RelationFetcherContract<OBJECT, T> {
    readonly fetcher: ObjectFetcher<OBJECT>;
    private readonly getName: (object: OBJECT) => string;
    private readonly getListName?: (object: OBJECT) => string;
    private readonly compare?: (a: OBJECT, b: OBJECT) => number;
    private readonly getDescription?: (object: OBJECT) => string;
    private readonly getValue: (object: OBJECT) => T;
    private readonly getImage?: (object: OBJECT) => Image | null;
    private readonly getInitials?: (object: OBJECT) => ThumbnailInitials | null;
    private readonly getCount?: (object: OBJECT) => number | null;
    private readonly canChoose?: (object: OBJECT) => boolean;
    readonly filter?: StamhoofdFilter;
    private readonly limit?: number;
    private readonly sort?: SortList;
    readonly subFilter?: RelationFetcherSubFilter;

    constructor({ fetcher, getName, getListName, getDescription, getValue, getImage, getInitials, getCount, canChoose, filter, limit, sort, compare, subFilter }: {
        fetcher: ObjectFetcher<OBJECT>;
        getName: (object: OBJECT) => string;
        /** Name in the list while an option of the sub filter is chosen, when that option already says part of the name. */
        getListName?: (object: OBJECT) => string;
        getValue: (object: OBJECT) => T;
        getDescription?: (object: OBJECT) => string;
        /** Small image shown before the name of an option. */
        getImage?: (object: OBJECT) => Image | null;
        /** Letters and color shown before the name of an option without an image. */
        getInitials?: (object: OBJECT) => ThumbnailInitials | null;
        /** Number shown after the name of an option, only when the object already has it (no request per option). */
        getCount?: (object: OBJECT) => number | null;
        /** Leaves the objects out of the list that the user cannot filter on, such as groups the admin cannot read. */
        canChoose?: (object: OBJECT) => boolean;
        filter?: StamhoofdFilter;
        limit?: number;
        sort?: SortList;
        /** Orders the loaded values in the list, after the server sorted them with `sort`. */
        compare?: (a: OBJECT, b: OBJECT) => number;
        subFilter?: RelationFetcherSubFilter;
    }) {
        this.fetcher = fetcher;
        this.getName = getName;
        this.getListName = getListName;
        this.compare = compare;
        this.getDescription = getDescription;
        this.getValue = getValue;
        this.getImage = getImage;
        this.getInitials = getInitials;
        this.getCount = getCount;
        this.canChoose = canChoose;
        this.filter = filter;
        this.limit = limit;
        this.sort = sort;
        this.subFilter = subFilter;
    }

    configureInfiniteObjectFetcher(infiniteObjectFetcher: InfiniteObjectFetcher<OBJECT>) {
        if (this.filter) {
            infiniteObjectFetcher.baseFilter = this.filter;
        }
        if (this.sort) {
            infiniteObjectFetcher.sort = this.sort;
        }
        if (this.limit) {
            infiniteObjectFetcher.limit = this.limit;
        }
    }

    resultsToOptions(results: OBJECT[]): RelationFilterOption<T>[] {
        const choosable = this.canChoose ? results.filter(this.canChoose) : results;
        const sorted = this.compare ? [...choosable].sort(this.compare) : choosable;
        return sorted.map((object) => {
            const option: RelationFilterOption<T> = { name: this.getName(object), value: this.getValue(object) };
            if (this.getListName) {
                option.listName = this.getListName(object);
            }
            if (this.getDescription) {
                option.description = this.getDescription(object);
            }
            const image = this.getImage?.(object);
            if (image) {
                option.image = image;
            }
            const initials = this.getInitials?.(object);
            if (initials) {
                option.initials = initials;
            }
            const count = this.getCount?.(object);
            if (count !== undefined && count !== null) {
                option.count = count;
            }
            return option;
        });
    }
}
