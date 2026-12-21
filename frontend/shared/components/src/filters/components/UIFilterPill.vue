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
        :interactive="pill.interactive"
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
}>(), {
    size: undefined,
    readonly: false,
});

// The en/of of a filter group is the operator to switch it. A read-only pill only shows the word between its conditions.
const operator = computed(() => props.readonly && props.pill.conditions && !props.pill.name ? undefined : props.pill.operator);
</script>
