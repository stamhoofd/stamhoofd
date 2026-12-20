import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue, watchEffect } from 'vue';
import type { GroupUIFilter } from '../GroupUIFilter';
import { combinesWithOr } from '../GroupUIFilterEditing';

/**
 * The pills of the root filter of a table: one per filter, combined with “and”. A root group with “or” can't be split
 * into such pills, so it is one filter group pill.
 * A root whose builder combines with “or” by default stays “or”: a new filter then shows more results.
 */
export function useRootFilterPills(source: MaybeRefOrGetter<GroupUIFilter>) {
    const isOrGroup = computed(() => combinesWithOr(toValue(source)));
    const pills = computed(() => isOrGroup.value ? [toValue(source)] : toValue(source).filters);

    // One filter or none shows as a normal pill. Without this, filters added later would follow an en/of that the pills
    // no longer show. A root that combines its filters with "of" by default (the audit log) keeps it.
    watchEffect(() => {
        const filter = toValue(source);
        if (filter.filters.length <= 1 && filter.mode !== filter.builder.defaultMode) {
            filter.mode = filter.builder.defaultMode;
        }
    });

    function clear() {
        const filter = toValue(source);
        filter.filters = [];
        filter.mode = filter.builder.defaultMode;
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
