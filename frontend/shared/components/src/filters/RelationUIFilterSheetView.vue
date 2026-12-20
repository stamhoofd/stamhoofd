<template>
    <STMenu :title="title" :loading="loading" :submit-label="appliedHandler ? $t('%bt') : undefined" @submit="apply" @reach-end="infiniteObjectFetcher.setReachedEnd($event)">
        <template v-if="searchEnabled || errorBox" #prefix>
            <STMenuSearch v-if="searchEnabled" v-model="query" server-search />
            <STErrorsDefault v-if="errorBox" :error-box="errorBox" />
        </template>
        <STMenuItem
            v-for="option of options"
            :key="String(option.value)"
            :label="option.name"
            :description="option.description"
            :highlight="query"
            check="checkbox"
            :checked="isSelected(option)"
            :count="option.count"
            @click="toggle(option)"
        >
            <template #left>
                <FilterOptionIcon :option="option" />
            </template>
        </STMenuItem>
    </STMenu>
</template>

<script lang="ts" setup generic="T extends string | number | Date | null | boolean, ObjectType extends { id: string }">
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSearch from '@stamhoofd/ui/overlays/STMenuSearch.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import FilterOptionIcon from './components/FilterOptionIcon.vue';
import type { RelationUIFilter } from './RelationUIFilter';
import type { RelationFilterOption } from './RelationFilterTypes';
import { getRelationFilterDisplayOptions } from './relationFilterOptions';
import type { UIFilter, UIFilterSheetHandlers } from './UIFilter';

const props = withDefaults(defineProps<{
    filter: RelationUIFilter<T>;
    /** Called after every change, so the table and its pill update while ticking values. With an appliedHandler, only on Toepassen. */
    saveHandler: (filter: UIFilter) => void;
    appliedHandler?: UIFilterSheetHandlers['appliedHandler'];
    searchEnabled?: boolean;
}>(), {
    appliedHandler: null,
    searchEnabled: true,
});

// A new filter is not reactive yet: it only becomes part of the table at the first change.
// With Toepassen the view edits a copy, so going back without Toepassen changes nothing.
const filter = reactive<object>(props.appliedHandler ? props.filter.clone() : props.filter) as RelationUIFilter<T>;
const title = Formatter.capitalizeFirstLetter(filter.builder.name);
const relationFetcher = props.filter.relationFetcher;

const objectFetcher: ObjectFetcher<ObjectType> = relationFetcher.fetcher;
const infiniteObjectFetcher = useInfiniteObjectFetcher<ObjectType>(objectFetcher);
relationFetcher.configureInfiniteObjectFetcher(infiniteObjectFetcher);

const query = ref('');
watch(query, (value) => {
    infiniteObjectFetcher.setSearchQuery(value);
}, { immediate: true });

const errorBox = computed(() => infiniteObjectFetcher.errorState ? new ErrorBox(infiniteObjectFetcher.errorState) : null);
const loading = computed(() => infiniteObjectFetcher.hasMoreObjects && !infiniteObjectFetcher.errorState);

const options = computed(() => {
    const { pinnedOptions, regularOptions } = getRelationFilterDisplayOptions({
        defaultOptions: filter.defaultOptions,
        selectedOptions: filter.values,
        asyncOptions: relationFetcher.resultsToOptions(infiniteObjectFetcher.objects as ObjectType[]),
    });
    // The server searches the loaded options, the pinned ones are searched here
    const search = query.value.trim().toLocaleLowerCase();
    return [
        ...pinnedOptions.filter(option => option.name.toLocaleLowerCase().includes(search)),
        ...regularOptions,
    ];
});

function isSelected(option: RelationFilterOption<T>) {
    return filter.values.some(value => value.value === option.value);
}

function toggle(option: RelationFilterOption<T>) {
    const index = filter.values.findIndex(value => value.value === option.value);
    if (index === -1) {
        filter.values.push(option);
    } else {
        filter.values.splice(index, 1);
    }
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
