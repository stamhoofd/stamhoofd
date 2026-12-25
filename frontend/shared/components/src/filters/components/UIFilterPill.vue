<template>
    <STFilterPill
        :icon="pill.icon"
        :name="pill.name"
        :name-prefix="pill.namePrefix"
        :operator="operator"
        :value="pill.value"
        :conditions="pill.conditions"
        :connector="pill.connector"
        :size="size"
        :readonly="readonly"
        :interactive="interactive"
        v-on="canShowValues ? { click: showValues } : {}"
    >
        <template v-if="pill.visuals.length" #value-prefix>
            <STThumbnailStack v-if="pill.visuals.every(visual => visual.src || visual.image || visual.initials)" size="small">
                <FilterOptionIcon v-for="(visual, index) in pill.visuals" :key="index" :option="visual" size="small" />
            </STThumbnailStack>
            <template v-else>
                <FilterOptionIcon v-for="(visual, index) in pill.visuals" :key="index" :option="visual" size="small" />
            </template>
        </template>
    </STFilterPill>
</template>

<script setup lang="ts">
import STFilterPill from '@stamhoofd/ui/inputs/STFilterPill.vue';
import { computed } from 'vue';
import STThumbnailStack from '@stamhoofd/ui/typography/STThumbnailStack.vue';
import type { FilterPillSegment } from '@stamhoofd/ui/inputs/FilterPill.ts';
import { showValuesMenu } from '../showValuesMenu';
import type { UIFilterPillData } from '../UIFilterPillData';
import FilterOptionIcon from './FilterOptionIcon.vue';

/**
 * An STFilterPill for one filter. Other attributes (open) and the click and remove events go to the STFilterPill.
 */
const props = withDefaults(defineProps<{
    pill: UIFilterPillData;
    /** Defaults to the size an STConditionList around it chooses, or medium. */
    size?: 'small' | 'medium' | 'large';
    readonly?: boolean;
    /** A read-only pill that counts some of its values (“+2”) opens a menu with all of them. Not inside a row that is a button itself. */
    expandable?: boolean;
}>(), {
    size: undefined,
    readonly: false,
    expandable: false,
});

const canShowValues = computed(() => props.readonly && props.expandable && !!props.pill.allValues);
const interactive = computed<FilterPillSegment[]>(() => {
    if (canShowValues.value) {
        // A pill with only a name lists its values in the name
        return [props.pill.value || props.pill.conditions ? 'value' : 'name'];
    }
    return props.readonly ? [] : props.pill.interactive;
});

function showValues(_segment: FilterPillSegment, event: MouseEvent) {
    // The pill can be in a row that opens something else
    event.stopPropagation();
    showValuesMenu(props.pill.allValues ?? [], event);
}

// The en/of of a filter group is the operator to switch it. A read-only pill only shows the word between its conditions.
const operator = computed(() => props.readonly && props.pill.conditions && !props.pill.name ? undefined : props.pill.operator);
</script>
