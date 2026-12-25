import type { StamhoofdFilter } from '@stamhoofd/structures';

export interface ColumnGroup<Key> {
    /** Use when the group key describes a different value than the visible field. */
    readonly menuLabel?: string;
    /** The heading says all that the field says, so the rows in the group leave the field out. */
    readonly replacesField?: boolean;
    /** Query key when the stored list field ID differs from the sort index. */
    readonly sortKey?: string;
    getDirectionLabels?: () => { ASC: string; DESC: string };
    /** Validate keys from local preferences before passing them to filters and formatters. */
    isValidKey?: (key: unknown) => boolean;
    getName: (key: Key) => string;
    getFilter: (key: Key) => StamhoofdFilter;
    getStyle?: (key: Key) => { icon?: string; color?: string };
}

export class Column<T, ValueType> {
    readonly icon?: string;
    readonly group?: ColumnGroup<ValueType> & { getKey: (row: T) => ValueType };
    name: string;
    /** Replaces the name in the header of the column view only, e.g. # for an order number. */
    readonly headerName?: string;
    description?: string;
    enabled = true;
    index = 100;
    id: string;
    /** Previous storage key, only used when restoring column preferences. */
    readonly legacyId?: string;
    align?: 'left' | 'right' | 'center';
    allowSorting = true;

    /**
     * null means: generate width + save it,  based on grow property
     */
    width: number | null = null;

    /**
     * renderWidth is floored version of width, to use in CSS
     */
    renderWidth: number | null = null;

    /**
     * Minimum width in pixels. Best minimum is 100, because this is needed for sort icon + drag handle + padding
     */
    minimumWidth = 100;

    recommendedWidth = 100;
    private readonly listFormatWidth: number;

    /**
     * When growing, columns with grow = true will only grow (if all other columns have reached the recommended size)
     */
    grow = false;

    private readonly isListValueEmpty?: (value: ValueType) => boolean;
    private getValue: (val: T) => ValueType;
    private format: (val: ValueType, width: number) => string;

    /**
     * Implement if you need the full object to compare
     */
    private compareObjects: ((a: T, b: T) => number) | null;

    /**
     * Compare values using the return value of getValue
     * This is more performant because we can use caching
     */
    readonly compare: ((a: ValueType, b: ValueType) => number) | null;

    private getStyleForObject: ((val: T, isPrefix: boolean) => string) | null = null;
    private getStyle: ((val: ValueType, isPrefix: boolean) => string) | null = null;

    constructor(settings: {
        name: string;
        headerName?: string;
        icon?: string;
        description?: string;
        id?: string;
        legacyId?: string;
        index?: number;
        align?: 'left' | 'right' | 'center';
        enabled?: boolean;
        getValue: (val: T) => ValueType;
        /** Override the list's default omission of null, empty strings and empty arrays. */
        isListValueEmpty?: (value: ValueType) => boolean;
        format?: (val: ValueType, width: number) => string;
        compareObjects?: (a: T, b: T) => number;
        getStyle?: (val: ValueType, isPrefix: boolean) => string;
        getStyleForObject?: (val: T, isPrefix: boolean) => string;
        grow?: boolean;
        minimumWidth?: number;
        recommendedWidth?: number;
        allowSorting?: boolean;
    } & ({
        group: ColumnGroup<ValueType>;
        compare: (a: ValueType, b: ValueType) => number;
    } | {
        group?: undefined;
        compare?: (a: ValueType, b: ValueType) => number;
    })) {
        this.icon = settings.icon;
        // A collapsed group's key must sort exactly like the values of its rows.
        const group = settings.group;
        if (group) {
            this.group = {
                menuLabel: group.menuLabel,
                replacesField: group.replacesField,
                sortKey: group.sortKey,
                getDirectionLabels: group.getDirectionLabels?.bind(group),
                isValidKey: group.isValidKey?.bind(group),
                getKey: row => this.getValue(row),
                getName: key => group.getName(key),
                getFilter: key => group.getFilter(key),
                getStyle: group.getStyle?.bind(group),
            };
        }
        this.enabled = settings.enabled ?? true;
        this.index = settings.index ?? 100;
        this.name = settings.name;
        this.headerName = settings.headerName;
        this.description = settings.description;
        this.id = settings.id ?? settings.name;
        this.legacyId = settings.legacyId;

        this.getValue = settings.getValue;
        this.isListValueEmpty = settings.isListValueEmpty;
        this.format = settings.format ?? (val => val + '');

        this.compare = settings.compare ?? null;
        this.compareObjects = settings.compareObjects ?? null;
        this.getStyle = settings.getStyle ?? null;
        this.getStyleForObject = settings.getStyleForObject ?? null;

        this.grow = settings?.grow ?? false;
        this.minimumWidth = settings?.minimumWidth ?? 100;
        this.recommendedWidth = settings?.recommendedWidth ?? 100;
        // The column layout recalculates recommendedWidth from the displayed cells during resizing.
        this.listFormatWidth = this.recommendedWidth;
        this.align = settings.align;

        this.width = this.recommendedWidth;
        this.allowSorting = settings.allowSorting ?? true;
    }

    getFormattedValue(val: T) {
        return this.format(this.getValue(val), this.renderWidth ?? this.recommendedWidth);
    }

    /** Resolve expensive values only once for the list label, its style and the value itself. */
    getListField(row: T): { value?: unknown; label: string; style?: string } | undefined {
        const value = this.getValue(row);
        if (this.isListValueEmpty?.(value) ?? (value == null || value === '' || (Array.isArray(value) && !value.length))) {
            return;
        }
        const label = this.format(value, this.listFormatWidth).trim();
        if (label) {
            return { value, label, style: this.getStyleForObject?.(row, false) ?? this.getStyle?.(value, false) };
        }
    }

    doCompare(a: T, b: T): number {
        if (this.compare) {
            return this.compare(this.getValue(a), this.getValue(b));
        } else if (this.compareObjects) {
            return this.compareObjects(a, b);
        } else {
            return 0;
        }
    }

    getStyleFor(val: T | null, isPrefix = false) {
        if (val === null) {
            return '';
        }
        return this.getStyleForObject ? this.getStyleForObject(val, isPrefix) : this.getStyle ? this.getStyle(this.getValue(val), isPrefix) : '';
    }

    didReachMinimum() {
        return this.width && this.width <= this.minimumWidth;
    }
}
