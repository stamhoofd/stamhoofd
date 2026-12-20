import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue, watchEffect } from 'vue';
import type { GroupUIFilter } from '../GroupUIFilter';
import { GroupUIFilterMode } from '../GroupUIFilter';
import { combinesWithOr } from '../GroupUIFilterEditing';

/**
 * The pills of the root filter of a table: one per filter, combined with “and”. A root group with “or” can't be split
 * into such pills, so it is one filter group pill.
 */
export function useRootFilterPills(source: MaybeRefOrGetter<GroupUIFilter>) {
    const isOrGroup = computed(() => combinesWithOr(toValue(source)));
    const pills = computed(() => isOrGroup.value ? [toValue(source)] : toValue(source).filters);

    // One filter or none shows as a normal pill, which reads as "and". Without this, filters added later would be combined with "of".
    watchEffect(() => {
        const filter = toValue(source);
        if (filter.mode === GroupUIFilterMode.Or && filter.filters.length <= 1) {
            filter.mode = GroupUIFilterMode.And;
        }
    });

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
