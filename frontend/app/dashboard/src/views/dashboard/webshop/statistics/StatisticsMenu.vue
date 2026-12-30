<template>
    <STMenu :title="showTitle || canPop || bottomSheet ? choice.label : undefined" :icon="choice.icon" :label="choice.label" @submit="close">
        <template v-if="choice.searchable" #prefix>
            <STMenuSearch v-model="query" />
        </template>
        <STMenuSection>
            <STMenuItem v-for="option of visibleOptions" :key="option.value" :value="option.value" :label="option.label" :description="option.description" check="checkmark" :checked="option.value === choice.selected" @click="choose(option.value)" />
            <STMenuItem v-if="choice.range" :label="choice.range.label" :description="choice.range.description" arrow @click="showRange" />
        </STMenuSection>
        <STMenuSection v-if="choice.toggle">
            <STMenuItem :label="choice.toggle.label" check="checkbox" :checked="toggled" @click="toggle" />
        </STMenuSection>
        <STMenuSection v-if="next">
            <STMenuItem :label="next.choice.label" :description="next.description" :icon="next.choice.icon" arrow @click="showNext" />
        </STMenuSection>
    </STMenu>
</template>

<script lang="ts" setup>
import { ComponentWithProperties, useCanPop, useDismiss, useShow } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSearch from '@stamhoofd/ui/overlays/STMenuSearch.vue';
import STMenuSection from '@stamhoofd/ui/overlays/STMenuSection.vue';
import { useBottomSheet } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import { StringCompare } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import type { StatisticsChoice } from './StatisticsChoice';
import StatisticsRangeMenu from './StatisticsRangeMenu.vue';

/** The options of a StatisticsDropdownButton. Choosing one closes the menu. */
const props = defineProps<{
    choice: StatisticsChoice;
    /** Also shows the name of the choice above the options on desktop. */
    showTitle?: boolean;
    /** Another choice, which opens in the same menu. */
    next?: { choice: StatisticsChoice; description?: string; getComponent: () => ComponentWithProperties };
}>();

const canPop = useCanPop();
const dismiss = useDismiss();
const show = useShow();
const bottomSheet = useBottomSheet();

const query = ref('');
const visibleOptions = computed(() => props.choice.options.filter(option => StringCompare.contains(option.label, query.value)));

// The menu stays open, to see what changes
const toggled = ref(!!props.choice.toggle?.checked);
function toggle() {
    toggled.value = !toggled.value;
    props.choice.toggle?.change(toggled.value);
}

async function choose(value: string) {
    props.choice.choose(value);
    await close();
}

async function close() {
    await dismiss({ force: true });
}

async function showRange() {
    // Not loaded asynchronously: the view is small and opens without waiting
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    await show({ components: [new ComponentWithProperties(StatisticsRangeMenu, { range: props.choice.range! })] });
}

async function showNext() {
    await show({ components: [props.next!.getComponent()] });
}
</script>
