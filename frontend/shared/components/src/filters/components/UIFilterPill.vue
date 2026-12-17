<template>
    <STFilterPill
        :icon="pill.icon"
        :name="pill.name"
        :name-prefix="pill.namePrefix"
        :operator="pill.operator"
        :value="pill.value"
        :conditions="pill.conditions"
        :connector="pill.connector"
    >
        <template v-if="pill.visuals.length" #value-prefix>
            <STThumbnailStack v-if="pill.visuals.every(visual => visual.image)" size="small">
                <FilterOptionIcon v-for="(visual, index) in pill.visuals" :key="index" :option="visual" />
            </STThumbnailStack>
            <template v-else>
                <FilterOptionIcon v-for="(visual, index) in pill.visuals" :key="index" :option="visual" />
            </template>
        </template>
    </STFilterPill>
</template>

<script setup lang="ts">
import STFilterPill from '@stamhoofd/ui/inputs/STFilterPill.vue';
import STThumbnailStack from '@stamhoofd/ui/typography/STThumbnailStack.vue';
import type { UIFilterPillData } from '../UIFilterPillData';
import FilterOptionIcon from './FilterOptionIcon.vue';

/**
 * An STFilterPill for one filter. Other props (size, readonly, open) and the click and remove events go to the STFilterPill.
 */
defineProps<{
    pill: UIFilterPillData;
}>();
</script>
