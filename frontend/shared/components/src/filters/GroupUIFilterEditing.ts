import type { GroupUIFilterBuilder } from './GroupUIFilter';
import { GroupUIFilter, GroupUIFilterMode } from './GroupUIFilter';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';

/**
 * The filters to put in a group for an added or edited filter. A group that combines its filters like `group`
 * is merged into it, so each of its filters gets a pill.
 */
function filtersToInsert(group: GroupUIFilter, filter: UIFilter): UIFilter[] {
    const flattened = filter.flatten();
    if (!flattened) {
        return [];
    }
    const merge = flattened instanceof GroupUIFilter && flattened.builder === group.builder && flattened.mode === group.mode && !flattened.isInverted;
    return merge ? flattened.filters : [flattened];
}

/**
 * Whether the filters of a group are combined with "or". The pills show such a group as one filter group.
 */
export function combinesWithOr(group: GroupUIFilter) {
    return group.mode === GroupUIFilterMode.Or && group.filters.length > 1;
}

export type AddFilterOptions = {
    /** Position in the group. At the end by default. */
    index?: number;
    /**
     * For a relation or filter group, whose en/of applies to all of its conditions: the filter is added as one more
     * condition. Without it, the filter narrows the results like in the filters of a table.
     */
    followMode?: boolean;
};

/**
 * Adds a new filter to a group, so it narrows the results. An empty filter is not added.
 * Returns the filters that were added.
 */
export function addFilterToGroup(group: GroupUIFilter, filter: UIFilter, { index, followMode = false }: AddFilterOptions = {}): UIFilter[] {
    const flattened = filter.flatten();
    if (!flattened) {
        return [];
    }
    // Added to an "or" group, the filter would show more results: keep the "or" group as one filter instead
    if (!followMode && combinesWithOr(group)) {
        const orGroup = group.builder.andOrGroupBuilder.create();
        orGroup.mode = GroupUIFilterMode.Or;
        orGroup.filters = group.filters;
        group.filters = [orGroup];
        group.mode = GroupUIFilterMode.And;
        index = undefined;
    }
    const inserted = filtersToInsert(group, flattened);
    group.filters.splice(index ?? group.filters.length, 0, ...inserted);
    return inserted;
}

/**
 * Replaces a filter of a group with its edited version, at the same position. An edited filter that became empty is removed.
 * Returns the filters that took its place.
 */
export function replaceFilterInGroup(group: GroupUIFilter, filter: UIFilter, edited: UIFilter): UIFilter[] {
    const index = group.filters.indexOf(filter);
    if (index === -1) {
        return [];
    }
    const inserted = filtersToInsert(group, edited);
    group.filters.splice(index, 1, ...inserted);
    return inserted;
}

export function removeFilterFromGroup(group: GroupUIFilter, filter: UIFilter) {
    const index = group.filters.indexOf(filter);
    if (index !== -1) {
        group.filters.splice(index, 1);
    }
}

/**
 * Wraps a filter in a new filter of a relation, such as a filter on the age group inside "current registration".
 */
export function wrapFilterInRelation(relation: GroupUIFilterBuilder, filter: UIFilter): GroupUIFilter {
    const wrapped = relation.create();
    const flattened = filter.flatten();
    wrapped.filters = flattened ? [flattened] : [];
    return wrapped;
}

export type FilterEditOptions = Pick<AddFilterOptions, 'followMode'> & {
    /** Changes the edited filter before it is saved, such as wrapping it in a relation. */
    wrap?: (filter: UIFilter) => UIFilter;
    /** Called after every save or delete. */
    onChange?: () => void;
};

/**
 * Handlers for the editor of one filter in a group: a new filter, or `existing` when it is already in the group.
 * A live editor saves after every change: the first save adds the filter and later saves replace it. A filter that
 * became empty is removed, and a next save puts it back at the same position.
 */
export function createFilterEditHandlers(group: GroupUIFilter, existing: UIFilter | undefined, { followMode, wrap, onChange }: FilterEditOptions = {}): UIFilterSheetHandlers {
    // An en/of group that combines like `group` is saved as several filters
    let current: UIFilter[] = existing ? [existing] : [];
    let position: number | undefined;
    return {
        saveHandler: (edited: UIFilter) => {
            const next = wrap ? wrap(edited) : edited;
            for (const filter of current.slice(1)) {
                removeFilterFromGroup(group, filter);
            }
            const index = current.length ? group.filters.indexOf(current[0]) : -1;
            if (index === -1) {
                current = addFilterToGroup(group, next, { index: position, followMode });
            } else {
                current = replaceFilterInGroup(group, group.filters[index], next);
                position = index;
            }
            onChange?.();
        },
        deleteHandler: existing
            ? () => {
                    for (const filter of current) {
                        removeFilterFromGroup(group, filter);
                    }
                    onChange?.();
                }
            : null,
    };
}
