<template>
    <STMenu :title="title" :submit-label="appliedHandler ? $t('%bt') : undefined" @submit="apply">
        <template #prefix>
            <STMenuSearch v-model="query" />
        </template>
        <STMenuItem
            v-if="filter.configuration.showOptionSelectAll && !search"
            :label="$t('%eH')"
            check="checkbox"
            :checked="allSelected"
            @click="toggleAll"
        />
        <STMenuItem
            v-for="{ option, index } of visibleOptions"
            :key="index"
            :label="option.name"
            :highlight="query"
            check="checkbox"
            :checked="isSelected(option)"
            @click="toggle(option)"
        >
            <template #left>
                <FilterOptionIcon :option="option" />
            </template>
        </STMenuItem>
    </STMenu>
</template>

<script lang="ts" setup>
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSearch from '@stamhoofd/ui/overlays/STMenuSearch.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, nextTick, reactive, ref } from 'vue';
import FilterOptionIcon from './components/FilterOptionIcon.vue';
import type { MultipleChoiceUIFilter } from './MultipleChoiceUIFilter';
import type { MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilterTypes';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';

const props = defineProps<{
    filter: MultipleChoiceUIFilter;
    /** Called after every change, so the table and its pill update while ticking values. With an appliedHandler, only on Toepassen. */
    saveHandler: (filter: UIFilter) => void;
    appliedHandler?: UIFilterSheetHandlers['appliedHandler'];
}>();

// A new filter is not reactive yet: it only becomes part of the table at the first change.
// With Toepassen the view edits a copy, so going back without Toepassen changes nothing.
const filter = reactive<object>(props.appliedHandler ? props.filter.clone() : props.filter) as MultipleChoiceUIFilter;
const title = Formatter.capitalizeFirstLetter(filter.builder.name);

const query = ref('');
const search = computed(() => query.value.trim().toLocaleLowerCase());

const options = computed(() => filter.builder.multipleChoiceOptions);
const visibleOptions = computed(() => options.value
    .map((option, index) => ({ option, index }))
    .filter(({ option }) => option.name.toLocaleLowerCase().includes(search.value)));

const allSelected = computed(() => options.value.every(option => isSelected(option)));

function isSelected(option: MultipleChoiceUIFilterOption) {
    return filter.selectedOptions.some(o => o.value === option.value);
}

function toggle(option: MultipleChoiceUIFilterOption) {
    const index = filter.selectedOptions.findIndex(o => o.value === option.value);
    if (index === -1) {
        filter.selectedOptions.push(option);
    } else {
        filter.selectedOptions.splice(index, 1);
    }
    saveLive();
}

function toggleAll() {
    filter.selectedOptions = allSelected.value ? [] : [...options.value];
    saveLive();
}

function saveLive() {
    if (!props.appliedHandler) {
        props.saveHandler(filter);
    }
}

async function apply() {
    if (!props.appliedHandler) {
        return;
    }
    props.saveHandler(filter);
    await nextTick();
    await props.appliedHandler();
}
</script>
