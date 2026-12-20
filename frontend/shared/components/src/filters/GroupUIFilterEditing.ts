import type { GroupUIFilterBuilder } from './GroupUIFilter';
import { GroupUIFilter, GroupUIFilterMode } from './GroupUIFilter';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';

/**
 * Whether a filter group (en/of) adds nothing as a group inside `group`, because it combines its filters the same way.
 */
function combinesLike(group: GroupUIFilter, filter: UIFilter): filter is GroupUIFilter {
    return filter instanceof GroupUIFilter && !filter.builder.isRelation && !filter.isInverted && filter.mode === group.mode;
}

/**
 * The filters to put in a group for an added or edited filter. A filter group that combines its filters like `group`
 * is merged into it, so each of its filters gets a pill. With `keepGroup`, a new filter group stays a group.
 */
function filtersToInsert(group: GroupUIFilter, filter: UIFilter, { keepGroup = false }: Pick<AddFilterOptions, 'keepGroup'> = {}): UIFilter[] {
    if (keepGroup && filter instanceof GroupUIFilter) {
        return filter.filters.length ? [filter.clone()] : [];
    }
    const flattened = filter.flatten();
    if (!flattened) {
        return [];
    }
    return combinesLike(group, flattened) ? flattened.filters : [flattened];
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
    /**
     * For a new filter group (en/of): keep it as a group, also with one condition, so its pill opens the popover to add
     * the next one. It is cleaned up once that popover or the view of the group closes (`cleanUpFilterInGroup`).
     */
    keepGroup?: boolean;
};

/**
 * Adds a new filter to a group, so it narrows the results. An empty filter is not added.
 * Returns the filters that were added.
 */
export function addFilterToGroup(group: GroupUIFilter, filter: UIFilter, { index, followMode = false, keepGroup = false }: AddFilterOptions = {}): UIFilter[] {
    if (!filter.flatten()) {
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
    const inserted = filtersToInsert(group, filter, { keepGroup });
    group.filters.splice(index ?? group.filters.length, 0, ...inserted);
    return inserted;
}

/**
 * Replaces a filter of a group with its edited version, at the same position. An edited filter that became empty is removed.
 * Returns the filters that took its place.
 */
export function replaceFilterInGroup(group: GroupUIFilter, filter: UIFilter, edited: UIFilter, { keepGroup = false }: Pick<AddFilterOptions, 'keepGroup'> = {}): UIFilter[] {
    const index = group.filters.indexOf(filter);
    if (index === -1) {
        return [];
    }
    const inserted = filtersToInsert(group, edited, { keepGroup });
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
 * Cleans up a relation or filter group in `group` once its popover closes:
 * - without conditions, it is removed;
 * - a filter group with one condition becomes that condition;
 * - a filter group that combines like `group` is merged into it;
 * - `group` takes over the conditions and en/of of a filter group that is its only filter. In a table, a filter group
 *   with “of” becomes the filter group pill of the table, whose popover switches the whole table between en and of.
 */
export function cleanUpFilterInGroup(group: GroupUIFilter, filter: GroupUIFilter) {
    if (filter.filters.length === 0) {
        removeFilterFromGroup(group, filter);
        return;
    }
    if (filter.builder.isRelation || filter.isInverted) {
        return;
    }
    if (filter.filters.length > 1 && group.filters.length === 1 && group.filters.includes(filter)) {
        group.mode = filter.mode;
        group.filters = filter.filters;
        return;
    }
    if (filter.filters.length === 1 || combinesLike(group, filter)) {
        replaceFilterInGroup(group, filter, filter);
    }
}

/**
 * Cleans up every relation and filter group in `group`, like `cleanUpFilterInGroup`. Called when the popover of
 * `group` closes, so a subgroup that lost conditions or got the same en/of as `group` does not stay a group.
 */
export function cleanUpFiltersInGroup(group: GroupUIFilter) {
    for (const filter of group.filters.slice()) {
        if (filter instanceof GroupUIFilter) {
            cleanUpFilterInGroup(group, filter);
        }
    }
}

/**
 * The mode of a new filter group: the other one than the filters it is added to. A filter group with the same mode
 * would be merged into them. Inside a table that is “of”, inside an “of” group “en”.
 */
export function oppositeMode(mode: GroupUIFilterMode): GroupUIFilterMode {
    return mode === GroupUIFilterMode.And ? GroupUIFilterMode.Or : GroupUIFilterMode.And;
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

export type FilterEditOptions = Pick<AddFilterOptions, 'followMode' | 'keepGroup'> & {
    /** Changes the edited filter before it is saved, such as wrapping it in a relation. */
    wrap?: (filter: UIFilter) => UIFilter;
    /** Called after every save or delete. */
    onChange?: () => void;
};

/**
 * Handlers for the editor of one filter in a group: a new filter, or `existing` when it is already in the group.
 * A live editor saves after every change: the first save adds the filter and later saves replace it. A filter that
 * became empty is removed, and a next save puts it back at the same position. For a filter group kept with
 * `keepGroup`, `closeHandler` cleans it up in `group` once its view closes.
 */
export function createFilterEditHandlers(group: GroupUIFilter, existing: UIFilter | undefined, { followMode, keepGroup, wrap, onChange }: FilterEditOptions = {}): UIFilterSheetHandlers {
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
                current = addFilterToGroup(group, next, { index: position, followMode, keepGroup });
            } else {
                current = replaceFilterInGroup(group, group.filters[index], next, { keepGroup });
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
        closeHandler: () => {
            const [saved] = current;
            // A group with one condition stays a group, so its pill opens the popover to add the next one
            if (current.length === 1 && saved instanceof GroupUIFilter && saved.filters.length > 1 && group.filters.includes(saved)) {
                cleanUpFilterInGroup(group, saved);
                onChange?.();
            }
        },
    };
}
