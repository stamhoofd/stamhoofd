<template>
    <div class="st-view" data-testid="events-overview">
        <STNavigationBar :title="$t(`%uB`)" />

        <main>
            <h1>
                {{ $t('%uB') }}
            </h1>

            <STSearchBar v-model="searchQuery">
                <STFilterButton ref="filterButton" :active="filterButtonActive" @click="editFilter" />
            </STSearchBar>
            <ListFilterPills :filter="pillsFilter" @add="editFilter" />

            <div v-for="group of groupedEvents" :key="group.title" class="container">
                <hr>
                <h2>{{ Formatter.capitalizeFirstLetter(group.title) }}</h2>

                <STList>
                    <EventRow v-for="event of group.events" :key="event.id" :event="event" :attendances="ownAttendances" @click="$navigate(Routes.Event, {properties: {event}})" />
                </STList>
            </div>

            <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t(`%KD`)" :filter-count="activeFilterCount" :unknown-filter="hasUnknownFilter" @clear-filter="clearFilter" />
        </main>
    </div>
</template>

<script setup lang="ts">
import ListFilterPills from '@stamhoofd/components/filters/components/ListFilterPills.vue';
import { useListFilter } from '@stamhoofd/components/filters/components/useListFilter.ts';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STSearchBar from '@stamhoofd/ui/inputs/STSearchBar.vue';
import { defineRoute, useNavigate } from '@stamhoofd/browser-navigation';
import { useAppContext } from '@stamhoofd/components/context/appContext.ts';
import { useOwnAttendances } from '@stamhoofd/components/attendance/useOwnAttendances.ts';
import EventRow from '@stamhoofd/components/events/components/EventRow.vue';

import { useEventsObjectFetcher } from '@stamhoofd/components/fetchers/useEventsObjectFetcher.ts';
import { useEventUIFilterBuilders } from '@stamhoofd/components/filters/filterBuilders.ts';
import type { UIFilter } from '@stamhoofd/components/filters/UIFilter.ts';
import { useUIFilterInUrl } from '@stamhoofd/components/filters/useUIFilterInUrl.ts';

import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { useVisibilityChange } from '@stamhoofd/components/hooks/useVisibilityChange.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useInfiniteObjectFetcher } from '@stamhoofd/components/tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '@stamhoofd/components/tables/InfiniteObjectFetcherEnd.vue';
import { useMemberManager } from '@stamhoofd/frontend-application/MemberManager';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Event, isEqualFilter, LimitedFilteredRequest } from '@stamhoofd/structures';
import { hasAttendanceFeature } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onActivated, ref, watchEffect } from 'vue';

type ObjectType = Event;

const searchQuery = ref('');
const organization = useOrganization();
const platform = usePlatform();
const $navigate = useNavigate();
const memberManager = useMemberManager();
const organizations = computed(() => organization.value ? [organization.value] : (memberManager.family.organizations ?? []));
/** Filter on the organizations with attendance. National events never have it. Null when there are none. */
const attendanceOrganizationFilter = computed(() => {
    if (hasAttendanceFeature({ platform: platform.value })) {
        return { $neq: null };
    }
    const ids = organizations.value.filter(organization => hasAttendanceFeature({ platform: platform.value, organization })).map(o => o.id);
    return ids.length ? { $in: ids } : null;
});
const ownAttendances = useOwnAttendances(computed(() => attendanceOrganizationFilter.value !== null));
const filterBuilders = useEventUIFilterBuilders({ platform: platform.value, organizations: organizations.value, app: useAppContext() });

let recommendedFilter = filterBuilders.value[0].fromFilter(memberManager.family.getRecommendedEventsFilter());
const selectedUIFilter = ref(recommendedFilter) as Ref<null | UIFilter>;
// Before useUIFilterInUrl: a filter from the URL is not the default filter of the list
const { pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders, selectedUIFilter, defaultFilter: () => recommendedFilter?.build() ?? null });
useUIFilterInUrl(selectedUIFilter, filterBuilders, { defaultFilter: () => recommendedFilter?.build() ?? null });

function updateRecommendedFilter() {
    const oldRecommendedFilter = recommendedFilter?.build() ?? null;

    recommendedFilter = filterBuilders.value[0].fromFilter(memberManager.family.getRecommendedEventsFilter());

    const currentFilter = selectedUIFilter.value?.build() ?? null;

    if (isEqualFilter(currentFilter, oldRecommendedFilter)) {
        selectedUIFilter.value = recommendedFilter;
    }
}

onActivated(() => {
    updateRecommendedFilter();
});

useVisibilityChange(() => {
    updateRecommendedFilter();
});

enum Routes {
    Event = 'activiteit',
}

defineRoute({
    name: Routes.Event,
    url: '@year/@slug/@id',
    component: async () => (await import('@stamhoofd/components/events/EventView.vue')).default,
    params: {
        year: Number,
        slug: String,
        id: String,
    },
    paramsToProps: async (params) => {
        // Fetch event
        const events = await fetcher.objectFetcher.fetch(
            new LimitedFilteredRequest({
                filter: {
                    id: params.id,
                },
                limit: 1,
                sort: [],
            }),
        );

        if (events.results.length === 1) {
            return {
                event: events.results[0],
            };
        }
        Toast.error($t('%yc')).show();
        throw new Error('Event not found');
    },

    propsToParams(props) {
        const event = props.event;

        return {
            params: {
                year: event.startDate.getFullYear(),
                slug: Formatter.slug(event.name.toString()),
                id: event.id,
            },
        };
    },
});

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

function getRequiredFilter(): StamhoofdFilter | null {
    const filter: StamhoofdFilter = {
        '$or': [
            { startDate: { $gt: new Date() } },
            // Members can still answer
            ...(attendanceOrganizationFilter.value ? [{ 'organizationId': attendanceOrganizationFilter.value, 'endDate': { $gt: new Date() }, 'meta.attendanceEnabled': true, 'meta.attendanceByMembers': true, 'meta.attendanceDaysBefore': null }] : []),
        ],
        'meta.visible': true,
    };

    // filter should not be shown if only 1 organization in userMode organization (will always be true in organization mode)
    if (STAMHOOFD.userMode === 'organization' && organizations.value.length === 1) {
        filter['organizationId'] = organizations.value[0].id;
    }

    return filter;
}

</script>
