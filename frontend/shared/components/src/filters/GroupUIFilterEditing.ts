import type { GroupUIFilterBuilder } from './GroupUIFilter';
import { GroupUIFilter } from './GroupUIFilter';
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
 * Adds a new filter at the end of a group. An empty filter is not added.
 */
export function addFilterToGroup(group: GroupUIFilter, filter: UIFilter) {
    group.filters.push(...filtersToInsert(group, filter));
}

/**
 * Replaces a filter of a group with its edited version, at the same position. An edited filter that became empty is removed.
 */
export function replaceFilterInGroup(group: GroupUIFilter, filter: UIFilter, edited: UIFilter) {
    const index = group.filters.indexOf(filter);
    if (index === -1) {
        return;
    }
    group.filters.splice(index, 1, ...filtersToInsert(group, edited));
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
