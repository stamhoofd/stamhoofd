import { reportBrowserException } from '#errors/reportCaughtException';
import { Request } from '@stamhoofd/common-networking';
import type { InfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import type { Image, SortList, StamhoofdFilter } from '@stamhoofd/structures';
import { LimitedFilteredRequest, mergeFilters } from '@stamhoofd/structures';
import { markRaw, shallowReactive } from 'vue';
import type { ThumbnailInitials } from '../thumbnails/thumbnailInitials';
import type { FilterOptionVisual } from './FilterOptionVisual';
import type { RelationFilterOption, RelationFetcherSubFilterOption, RelationFetcherContract, RelationFetcherSubFilterContract } from './RelationFilterTypes';
import { withoutFilterName } from './withoutFilterName';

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
        /** Gets the options with their shown name, without the name of the sub filter, so match on `filter`. */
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
        // The options are listed below the name of the sub filter, so “Werkjaar 2026” shows as “2026”
        this.options = (await this.getOptions()).map(option => ({ ...option, name: withoutFilterName(option.name, this.name) }));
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
    private readonly largeImage: boolean;
    private readonly getInitials?: (object: OBJECT) => ThumbnailInitials | null;
    private readonly getIcon?: (object: OBJECT) => string;
    private readonly getCount?: (object: OBJECT) => number | null;
    private readonly canChoose?: (object: OBJECT) => boolean;
    private readonly valueFilterKey?: string;
    readonly filter?: StamhoofdFilter;
    private readonly limit?: number;
    private readonly sort?: SortList;
    readonly subFilter?: RelationFetcherSubFilter;
    private readonly keepObjects: boolean;

    // The visuals loaded by getVisual. Reactive, so a pill that read a value before it loaded shows it once it arrives.
    private readonly visuals = shallowReactive(new Map<T, FilterOptionVisual>());
    // Not reactive: getVisual adds to them while a pill renders
    private readonly requestedValues = markRaw(new Set<T>());
    private pendingValues = markRaw<T[]>([]);
    private readonly loadedObjects = markRaw(new Map<T, OBJECT>());

    constructor({ fetcher, getName, getListName, getDescription, getValue, getImage, largeImage, getInitials, getIcon, getCount, canChoose, valueFilterKey, filter, limit, sort, compare, subFilter, keepObjects }: {
        fetcher: ObjectFetcher<OBJECT>;
        getName: (object: OBJECT) => string;
        /** Name in the list while an option of the sub filter is chosen, when that option already says part of the name. */
        getListName?: (object: OBJECT) => string;
        getValue: (object: OBJECT) => T;
        getDescription?: (object: OBJECT) => string;
        /** Small image shown before the name of an option. */
        getImage?: (object: OBJECT) => Image | null;
        /** Shows the image of getImage large on the right of the row instead, such as the cover photo of an activity that is too small to read before the name. */
        largeImage?: boolean;
        /** Letters and color shown before the name of an option without an image. */
        getInitials?: (object: OBJECT) => ThumbnailInitials | null;
        /** Icon shown before the name of an option without an image and initials. */
        getIcon?: (object: OBJECT) => string;
        /** Number shown after the name of an option, only when the object already has it (no request per option). */
        getCount?: (object: OBJECT) => number | null;
        /** Leaves the objects out of the list that the user cannot filter on, such as groups the admin cannot read. */
        canChoose?: (object: OBJECT) => boolean;
        /** The key to filter the objects on by their value, such as `id`, so getVisual can load the image or initials of a value. */
        valueFilterKey?: string;
        filter?: StamhoofdFilter;
        limit?: number;
        sort?: SortList;
        /** Orders the loaded values in the list, after the server sorted them with `sort`. */
        compare?: (a: OBJECT, b: OBJECT) => number;
        subFilter?: RelationFetcherSubFilter;
        /** Keeps the listed objects in memory for `getLoadedObject`, to store more of a chosen object than its name. */
        keepObjects?: boolean;
    }) {
        this.fetcher = fetcher;
        this.getName = getName;
        this.getListName = getListName;
        this.compare = compare;
        this.getDescription = getDescription;
        this.getValue = getValue;
        this.getImage = getImage;
        this.largeImage = largeImage ?? false;
        this.getInitials = getInitials;
        this.getIcon = getIcon;
        this.getCount = getCount;
        this.canChoose = canChoose;
        this.valueFilterKey = valueFilterKey;
        this.filter = filter;
        this.limit = limit;
        this.sort = sort;
        this.subFilter = subFilter;
        this.keepObjects = keepObjects ?? false;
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

    /**
     * Whether the list has an option the user can choose, without a request when every object is choosable. Loads one
     * page: when more pages follow, a later page can have one. The request is built like the one of the list
     * (`configureInfiniteObjectFetcher` and `InfiniteObjectFetcher`), without a search query.
     */
    async hasChoosableOption(): Promise<boolean> {
        if (!this.canChoose) {
            return true;
        }
        const sort = this.sort ?? [];
        const { results, next } = await this.fetcher.fetch(new LimitedFilteredRequest({
            filter: mergeFilters([this.filter ?? null, this.fetcher.requiredFilter ?? null]),
            sort: this.fetcher.extendSort ? this.fetcher.extendSort([...sort]) : sort,
            limit: this.limit ?? 100,
        }), { shouldRetry: false });
        return !!next || results.some(this.canChoose);
    }

    resultsToOptions(results: OBJECT[]): RelationFilterOption<T>[] {
        const choosable = this.canChoose ? results.filter(this.canChoose) : results;
        const sorted = this.compare ? [...choosable].sort(this.compare) : choosable;
        return sorted.map((object) => {
            if (this.keepObjects) {
                this.loadedObjects.set(this.getValue(object), object);
            }
            const option: RelationFilterOption<T> = { name: this.getName(object), value: this.getValue(object) };
            if (this.getListName) {
                option.listName = this.getListName(object);
            }
            if (this.getDescription) {
                option.description = this.getDescription(object);
            }
            Object.assign(option, this.getVisualOfObject(object));
            const count = this.getCount?.(object);
            if (count !== undefined && count !== null) {
                option.count = count;
            }
            return option;
        });
    }

    /**
     * The object of a value the list has shown. Only with `keepObjects`.
     */
    getLoadedObject(value: T): OBJECT | null {
        return this.loadedObjects.get(value) ?? null;
    }

    private getVisualOfObject(object: OBJECT): FilterOptionVisual {
        const visual: FilterOptionVisual = {};
        const image = this.getImage?.(object);
        if (image) {
            visual.image = image;
            if (this.largeImage) {
                visual.largeImage = true;
            }
        }
        const initials = this.getInitials?.(object);
        if (initials) {
            visual.initials = initials;
        }
        if (this.getIcon) {
            visual.icon = this.getIcon(object);
        }
        return visual;
    }

    /**
     * The image or initials of a value. A stored filter, such as in the URL or sessionStorage, only keeps the name and
     * the value of an option, so a pill of a restored filter looks them up here. Null until the object of the value has
     * loaded, or when it has no image or initials. The values asked for at the same moment load in one request.
     */
    getVisual(value: T): FilterOptionVisual | null {
        // A value null is an option such as “no group”, without an object
        if (value === null || !this.valueFilterKey || (!this.getImage && !this.getInitials)) {
            return null;
        }
        const loaded = this.getLoadedObject(value);
        if (loaded) {
            return this.getVisualOfObject(loaded);
        }
        if (!this.requestedValues.has(value)) {
            this.requestedValues.add(value);
            this.pendingValues.push(value);
            if (this.pendingValues.length === 1) {
                queueMicrotask(() => {
                    void this.loadVisuals();
                });
            }
        }
        return this.visuals.get(value) ?? null;
    }

    private async loadVisuals() {
        const values = this.pendingValues;
        this.pendingValues = markRaw([]);
        const key = this.valueFilterKey;
        if (!key) {
            return;
        }
        // The endpoints return at most 100 objects at once
        const chunks: T[][] = [];
        for (let i = 0; i < values.length; i += 100) {
            chunks.push(values.slice(i, i + 100));
        }
        await Promise.all(chunks.map(async (chunk) => {
            try {
                const { results } = await this.fetcher.fetch(new LimitedFilteredRequest({ filter: { [key]: { $in: chunk } }, limit: chunk.length }), { shouldRetry: false });
                for (const object of results) {
                    this.visuals.set(this.getValue(object), this.getVisualOfObject(object));
                }
            } catch (error) {
                // The pill shows the values without their images, until it asks for them again
                for (const value of chunk) {
                    this.requestedValues.delete(value);
                }
                if (!Request.isAbortError(error) && !Request.isNetworkError(error)) {
                    reportBrowserException('browser.components.relation_fetcher_visuals', error);
                }
            }
        }));
    }
}
