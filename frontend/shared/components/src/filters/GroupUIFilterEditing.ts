import type { GroupUIFilterBuilder } from './GroupUIFilter';
import { GroupUIFilter, GroupUIFilterMode } from './GroupUIFilter';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';

/*
 * Edits by the user keep the structure they build: a filter group (en/of) stays a group, also with one condition or
 * with the same en/of as the filters around it, and nothing is merged into its parent. Only a group without conditions
 * is removed. Simplifying is for reading a stored filter (`GroupUIFilterBuilder.fromStoredFilter`).
 */

/**
 * The filter to put in a group for an added or edited filter, or null when it is empty. A relation or filter group
 * is saved as a copy, so the view that edits it does not change the filter in the group.
 */
function filterToInsert(filter: UIFilter): UIFilter | null {
    if (filter instanceof GroupUIFilter) {
        return filter.filters.length ? filter.clone() : null;
    }
    return filter.flatten();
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
     * condition. Without it, the filter is added to the root of a list, whose filters are combined with “en”.
     */
    followMode?: boolean;
};

/**
 * Adds a new filter to a group. An empty filter is not added.
 * Returns the filter that was added.
 */
export function addFilterToGroup(group: GroupUIFilter, filter: UIFilter, { index, followMode = false }: AddFilterOptions = {}): UIFilter | null {
    const inserted = filterToInsert(filter);
    if (!inserted) {
        return null;
    }
    // In the root of a list a new filter narrows the results (“en”). A root with “of”, such as a recommended filter read
    // with `fromFilter`, stays one filter group pill and the new filter is added next to it.
    if (!followMode && group.mode === GroupUIFilterMode.Or) {
        if (group.filters.length > 1) {
            const orGroup = group.builder.andOrGroupBuilder.create();
            orGroup.mode = GroupUIFilterMode.Or;
            orGroup.filters = group.filters;
            group.filters = [orGroup];
            index = undefined;
        }
        group.mode = GroupUIFilterMode.And;
    }
    group.filters.splice(index ?? group.filters.length, 0, inserted);
    return inserted;
}

/**
 * Replaces a filter of a group with its edited version, at the same position. An edited filter that became empty is removed.
 * Returns the filter that took its place.
 */
export function replaceFilterInGroup(group: GroupUIFilter, filter: UIFilter, edited: UIFilter): UIFilter | null {
    const index = group.filters.indexOf(filter);
    if (index === -1) {
        return null;
    }
    const inserted = filterToInsert(edited);
    if (inserted) {
        group.filters.splice(index, 1, inserted);
    } else {
        group.filters.splice(index, 1);
    }
    return inserted;
}

export function removeFilterFromGroup(group: GroupUIFilter, filter: UIFilter) {
    const index = group.filters.indexOf(filter);
    if (index !== -1) {
        group.filters.splice(index, 1);
    }
}

/**
 * Removes a relation or filter group without conditions from `group`, once its popover or view closes.
 */
export function removeFilterIfEmpty(group: GroupUIFilter, filter: GroupUIFilter) {
    if (filter.filters.length === 0) {
        removeFilterFromGroup(group, filter);
    }
}

/**
 * Removes every relation and filter group without conditions from `group`, once the popover or view of `group` closes.
 */
export function removeEmptyFiltersInGroup(group: GroupUIFilter) {
    for (const filter of group.filters.slice()) {
        if (filter instanceof GroupUIFilter) {
            removeFilterIfEmpty(group, filter);
        }
    }
}

/**
 * The mode of a new filter group: the other one than the filters it is added to, because a group with the same en/of
 * would change nothing. Inside a table that is “of”, inside an “of” group “en”.
 */
export function oppositeMode(mode: GroupUIFilterMode): GroupUIFilterMode {
    return mode === GroupUIFilterMode.And ? GroupUIFilterMode.Or : GroupUIFilterMode.And;
}

/**
 * Wraps a filter in a new filter of a relation, such as a filter on the age group inside "current registration".
 */
export function wrapFilterInRelation(relation: GroupUIFilterBuilder, filter: UIFilter): GroupUIFilter {
    const wrapped = relation.create();
    const inserted = filterToInsert(filter);
    wrapped.filters = inserted ? [inserted] : [];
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
    let current: UIFilter | null = existing ?? null;
    let position: number | undefined;
    return {
        saveHandler: (edited: UIFilter) => {
            const next = wrap ? wrap(edited) : edited;
            const index = current ? group.filters.indexOf(current) : -1;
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
                    if (current) {
                        removeFilterFromGroup(group, current);
                    }
                    onChange?.();
                }
            : null,
    };
}
