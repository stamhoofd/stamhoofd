import type { GroupUIFilterBuilder } from './GroupUIFilter';
import { GroupUIFilter, GroupUIFilterMode } from './GroupUIFilter';
import type { UIFilter } from './UIFilter';

/**
 * The filters to put in a group for an added or edited filter. A group that combines its filters like `group`
 * is merged into it, so each of its filters gets a pill.
 */
function filtersToInsert(group: GroupUIFilter, filter: UIFilter): UIFilter[] {
    const flattened = filter.flatten();
    if (!flattened) {
        return [];
    }
    const merge = flattened instanceof GroupUIFilter && flattened.builder === group.builder && flattened.mode === group.mode;
    return merge ? flattened.filters : [flattened];
}

/**
 * Whether the filters of a group are combined with "or". The pills show such a group as one filter group.
 */
export function combinesWithOr(group: GroupUIFilter) {
    return group.mode === GroupUIFilterMode.Or && group.filters.length > 1;
}

/**
 * Adds a new filter to a group, so it narrows the results: at the end, or at `index`. An empty filter is not added.
 * Returns the filters that were added.
 */
export function addFilterToGroup(group: GroupUIFilter, filter: UIFilter, index?: number): UIFilter[] {
    const flattened = filter.flatten();
    if (!flattened) {
        return [];
    }
    // Added to an "or" group, the filter would show more results: keep the "or" group as one filter instead
    if (combinesWithOr(group)) {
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
