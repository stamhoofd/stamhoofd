<template>
    <STMenu :title="bottomSheet ? label : undefined" :label="label" :spacing="bottomSheet ? 'large' : 'default'">
        <template #list-prefix>
            <div class="content" :data-bottom-sheet="bottomSheet ? '' : undefined">
                <STColorPicker v-model="color" />
            </div>
        </template>
    </STMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import STMenu from '../overlays/STMenu.vue';
import { useBottomSheet } from '../overlays/useBottomSheet.ts';
import STColorPicker from './STColorPicker.vue';

/** What an STColorInput opens below its button, or in a bottom sheet on a phone. */
const props = defineProps<{
    label: string;
    getColor: () => string | null;
    colorHandler: (color: string | null) => void;
}>();

const bottomSheet = useBottomSheet();
const color = computed({
    get: () => props.getColor(),
    set: value => props.colorHandler(value),
});
</script>

<style scoped>
.content {
    padding: 12px;

    &[data-bottom-sheet] {
        padding: 16px 20px 20px;
    }
}
</style>
