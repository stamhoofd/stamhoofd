import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';
import type { GroupUIFilter } from '../GroupUIFilter';
import { GroupUIFilterMode } from '../GroupUIFilter';
import { combinesWithOr } from '../GroupUIFilterEditing';

/**
 * The pills of the root filter of a table: one per filter, combined with “and”. A root group with “or”, such as a
 * recommended filter read with `fromFilter`, can't be split into such pills, so it is one filter group pill. A new filter
 * is added next to it (see `addFilterToGroup`).
 */
export function useRootFilterPills(source: MaybeRefOrGetter<GroupUIFilter>) {
    const isOrGroup = computed(() => combinesWithOr(toValue(source)));
    const pills = computed(() => isOrGroup.value ? [toValue(source)] : toValue(source).filters);

    function clear() {
        const filter = toValue(source);
        filter.filters = [];
        filter.mode = GroupUIFilterMode.And;
    }

    /** Removes the filter of the pill at `index`. The filter group pill of an "or" group removes all filters. */
    function remove(index: number) {
        if (isOrGroup.value) {
            clear();
            return;
        }
        if (index === -1) {
            return;
        }
        toValue(source).filters.splice(index, 1);
    }

    return { isOrGroup, pills, remove, clear };
}
