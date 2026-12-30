<template>
    <STMenu :title="title" :loading="loading" :empty-text="query || options.length ? undefined : emptyText" @reach-end="reachEnd">
        <template v-if="searchEnabled || errorBox" #prefix>
            <STMenuSearch v-if="searchEnabled" v-model="query" />
            <STErrorsDefault v-if="errorBox" :error-box="errorBox" />
        </template>
        <!-- Hidden while searching: Enter then checks the first value instead of opening the options of the sub filter -->
        <STMenuSection v-if="subFilter && subFilterOption && !query" :title="subFilter.name">
            <STMenuItem :label="subFilterOption.name" arrow @click="chooseSubFilterOption" />
        </STMenuSection>
        <STMenuSection>
            <STMenuItem
                v-for="{ option, label } of options"
                :key="String(option.value)"
                :label="label"
                :description="option.description"
                :highlight="query"
                check="checkbox"
                :checked="isSelected(option)"
                :count="option.count"
                @click="toggle(option)"
            >
                <template v-if="!option.largeImage" #left>
                    <FilterOptionIcon :option="option" />
                </template>
                <template v-else #right>
                    <FilterOptionIcon :option="option" size="large" />
                </template>
            </STMenuItem>
        </STMenuSection>
    </STMenu>
</template>

<script lang="ts" setup generic="T extends string | number | Date | null | boolean, ObjectType extends { id: string }">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { reportBrowserException } from '#errors/reportCaughtException';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import type { ObjectFetcher } from '#tables/classes/ObjectFetcher.ts';
import { useShow } from '@stamhoofd/browser-navigation';
import STMenu from '@stamhoofd/ui/overlays/STMenu.vue';
import STMenuItem from '@stamhoofd/ui/overlays/STMenuItem.vue';
import STMenuSearch from '@stamhoofd/ui/overlays/STMenuSearch.vue';
import STMenuSection from '@stamhoofd/ui/overlays/STMenuSection.vue';
import { mergeFilters } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import FilterOptionIcon from './components/FilterOptionIcon.vue';
import type { RelationUIFilter } from './RelationUIFilter';
import type { RelationFetcherSubFilterOption, RelationFilterOption } from './RelationFilterTypes';
import { getRelationFilterDisplayOptions } from './relationFilterOptions';
import type { UIFilter } from './UIFilter';

const props = withDefaults(defineProps<{
    filter: RelationUIFilter<T>;
    /** Called after every change, so the table and its pill update while ticking values. */
    saveHandler: (filter: UIFilter) => void;
    searchEnabled?: boolean;
    /** Shown when there are no values to choose from. */
    emptyText?: string;
}>(), {
    searchEnabled: true,
    emptyText: undefined,
});

// A new filter is not reactive yet: it only becomes part of the table at the first change
const filter = reactive<object>(props.filter) as RelationUIFilter<T>;
const title = Formatter.capitalizeFirstLetter(filter.builder.name);
const relationFetcher = props.filter.relationFetcher;

const objectFetcher: ObjectFetcher<ObjectType> = relationFetcher.fetcher;
const infiniteObjectFetcher = useInfiniteObjectFetcher<ObjectType>(objectFetcher);
relationFetcher.configureInfiniteObjectFetcher(infiniteObjectFetcher);

const query = ref('');
const show = useShow();
const subFilter = relationFetcher.subFilter;
// The option of the sub filter (such as a period) that narrows the list of values. It is not part of the filter itself.
const subFilterOption = shallowRef<RelationFetcherSubFilterOption | null>(null);
// With a default option, nothing loads until that option is known, so the list never shows the values of every period first
let waitsForSubFilter = !!subFilter?.shouldHaveDefaultFilter;
let reachedEnd = false;
let unmounted = false;
onBeforeUnmount(() => {
    unmounted = true;
});

watch(query, (value) => {
    if (!waitsForSubFilter) {
        infiniteObjectFetcher.setSearchQuery(value);
    }
}, { immediate: true });

function setSubFilterOption(option: RelationFetcherSubFilterOption) {
    subFilterOption.value = option;
    infiniteObjectFetcher.setFilter(mergeFilters([option.filter, relationFetcher.filter ?? null]));
}

function stopWaiting() {
    waitsForSubFilter = false;
    infiniteObjectFetcher.setSearchQuery(query.value);
    infiniteObjectFetcher.setReachedEnd(reachedEnd);
}

if (subFilter) {
    subFilter.loadOptions().then((options) => {
        if (unmounted) {
            return;
        }
        setSubFilterOption(subFilter.getDefaultOption(options));
        stopWaiting();
    }).catch((error: unknown) => {
        reportBrowserException('browser.components.relation_uifilter_sheet_view', error);
        // Without its options, the list shows the values of every period
        if (!unmounted) {
            stopWaiting();
        }
    });
}

function reachEnd(reached: boolean) {
    reachedEnd = reached;
    if (!waitsForSubFilter) {
        infiniteObjectFetcher.setReachedEnd(reached);
    }
}

async function chooseSubFilterOption() {
    if (!subFilter) {
        return;
    }
    await show({
        components: [
            AsyncComponent(() => import('./RelationSubFilterSheetView.vue'), {
                title: subFilter.name,
                options: await subFilter.getAllOptions(),
                selected: subFilterOption.value,
                chooseHandler: setSubFilterOption,
            }),
        ],
    });
}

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
    // The loaded values belong to the chosen option of the sub filter, so they can leave out what it already says. Not
    // while searching, when that option is hidden. A pinned value can be from another option, such as another period,
    // and keeps its full name.
    const narrowed = !!subFilterOption.value?.filter && !search;
    return [
        ...pinnedOptions.filter(option => option.name.toLocaleLowerCase().includes(search)).map(option => ({ option, label: option.name })),
        ...regularOptions.map(option => ({ option, label: narrowed ? (option.listName ?? option.name) : option.name })),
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
    props.saveHandler(filter);
}
</script>
