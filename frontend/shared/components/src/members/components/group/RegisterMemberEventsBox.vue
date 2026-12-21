<template>
    <div class="container">
        <div class="input-with-buttons">
            <div>
                <form class="input-icon-container icon search small gray" @submit.prevent="blurFocus">
                    <input v-model="searchQuery" v-autofocus="true" class="input" name="search" type="search" inputmode="search" enterkeyhint="search" autocorrect="off" autocomplete="off" :spellcheck="false" autocapitalize="off" data-testid="event-search-input" :placeholder="$t(`%KC`)">
                </form>
            </div>
            <div>
                <STFilterButton ref="filterButton" :active="filterButtonActive" @click="editFilter" />
            </div>
        </div>
        <ListFilterPills :filter="pillsFilter" @add="editFilter" />

        <div v-for="group of groupedEvents" :key="group.title" class="container">
            <hr>
            <h2>{{ Formatter.capitalizeFirstLetter(group.title) }}</h2>

            <STList>
                <EventRow v-for="event of group.events" :key="event.id" :event="event" data-testid="event-button" @click="$emit('select', event)" />
            </STList>
        </div>

        <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t(`%KD`)" :filter-count="activeFilterCount" :unknown-filter="hasUnknownFilter" @clear-filter="clearFilter" />
    </div>
</template>

<script setup lang="ts">
import ListFilterPills from '#filters/components/ListFilterPills.vue';
import { useListFilter } from '#filters/components/useListFilter.ts';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import EventRow from '#events/components/EventRow.vue';
import { useEventsObjectFetcher } from '#fetchers/useEventsObjectFetcher.ts';
import type { UIFilter } from '#filters/UIFilter.ts';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import type { Organization, PlatformMember } from '@stamhoofd/structures';
import { Event } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watchEffect } from 'vue';
import { useRegisterMemberEventsFilter } from './useRegisterMemberEventsFilter';

const props = defineProps<{
    member: PlatformMember;
    organization: Organization;
}>();

defineEmits<{
    (e: 'select', event: Event): void;
}>();

type ObjectType = Event;

const searchQuery = ref('');

const { filterBuilders, createRecommendedUIFilter, getRequiredFilter } = useRegisterMemberEventsFilter({
    member: props.member,
    organization: () => props.organization,
});

const selectedUIFilter = ref(createRecommendedUIFilter()) as Ref<null | UIFilter>;
const { pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders, selectedUIFilter });

const objectFetcher = useEventsObjectFetcher({
    get requiredFilter() {
        return getRequiredFilter();
    },
});

const fetcher = useInfiniteObjectFetcher<ObjectType>(objectFetcher);

const groupedEvents = computed(() => {
    return Event.group(fetcher.objects);
});

watchEffect(() => {
    fetcher.setSearchQuery(searchQuery.value);
    const filter = selectedUIFilter.value ? selectedUIFilter.value.build() : null;
    fetcher.setFilter(filter);
});

function blurFocus() {
    (document.activeElement as HTMLElement)?.blur();
}

</script>
