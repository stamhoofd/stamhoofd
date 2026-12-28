<template>
    <STMenu :title="bottomSheet ? label : undefined" :label="label" :spacing="bottomSheet ? 'large' : 'default'">
        <template #list-prefix>
            <div class="content" :data-bottom-sheet="bottomSheet ? '' : undefined">
                <STColorPicker ref="picker" v-model="color" :optional="optional" />
            </div>
        </template>
    </STMenu>
</template>

<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue';
import STMenu from '../overlays/STMenu.vue';
import { useBottomSheet } from '../overlays/useBottomSheet.ts';
import STColorPicker from './STColorPicker.vue';

/** What an STColorInput opens below its button, or in a bottom sheet on a phone. */
const props = defineProps<{
    label: string;
    /** Adds a button to the hex field that clears the color. */
    optional: boolean;
    getColor: () => string | null;
    colorHandler: (color: string | null) => void;
}>();

const bottomSheet = useBottomSheet();
const picker = useTemplateRef('picker');

// So the keyboard goes on in the picker instead of in the form behind it
onMounted(() => picker.value?.focus());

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
