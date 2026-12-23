<template>
    <div class="st-view">
        <STNavigationBar :title="title" />

        <main>
            <h1>{{ $t('%1a8') }}</h1>

            <SegmentedControl v-if="tabs.length > 1" v-model="selectedTab" :items="tabs.map(t => t.id)" :labels="tabs.map(t => t.label)" />

            <template v-if="selectedTab === Tab.Activities">
                <STSearchBar v-model="searchQuery">
                    <STFilterButton ref="filterButton" :active="filterButtonActive" @click="editFilter" />
                </STSearchBar>
                <ListFilterPills :filter="pillsFilter" @add="editFilter" />
            </template>

            <template v-if="selectedTab === Tab.Groups">
                <p>
                    <button type="button" class="button text" @click="switchPeriod">
                        <span>{{ period.period.name }}</span>
                        <span class="icon arrow-down-small" />
                    </button>
                </p>

                <div v-for="category in categoryTree.categories" :key="category.id" class="container">
                    <hr>
                    <h2>{{ category.settings.name }}</h2>
                    <STList>
                        <STListItem v-for="group in category.groups" :key="group.id" :selectable="true" @click="selectGroup(group)">
                            <template #left>
                                <GroupThumbnail :group="group" />
                            </template>

                            <h3 class="style-title-list">
                                {{ group.settings.name }}
                            </h3>
                            <p class="style-description-small">
                                {{ period.period.name }}
                            </p>

                            <template #right>
                                <span v-if="group.getMemberCount() !== null" class="style-description-small">{{ group.getMemberCount() }}</span>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </STList>
                </div>

                <hr>
                <h2>{{ $t('%1IZ') }}</h2>
                <Spinner v-if="loadingGroups" />
                <STList v-else-if="archivedGroups.length">
                    <STListItem v-for="group in archivedGroups" :key="group.id" :selectable="true" @click="selectGroup(group)">
                        <template #left>
                            <GroupThumbnail :group="group" />
                        </template>

                        <h3 class="style-title-list">
                            {{ group.settings.name }}
                        </h3>
                        <p class="style-description-small">
                            {{ period.period.name }}
                        </p>
                        <template #right>
                            <span v-if="group.getMemberCount() !== null" class="style-description-small">{{ group.getMemberCount() }}</span>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
                <p v-else class="info-box">
                    {{ $t('%KB') }}
                </p>
            </template>

            <template v-else>
                <STList>
                    <EventRow v-for="event of fetcher.objects" :key="event.id" :event="event" @click="selectGroup(event.group!)" />
                </STList>
                <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t(`%KD`)" :filter-count="activeFilterCount" :unknown-filter="hasUnknownFilter" @clear-filter="clearFilter" />
            </template>
        </main>
    </div>
</template>

<script lang="ts" setup>
import ListFilterPills from '#filters/components/ListFilterPills.vue';
import { useListFilter } from '#filters/components/useListFilter.ts';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STSearchBar from '@stamhoofd/ui/inputs/STSearchBar.vue';
import { reportCaughtException } from '#errors/reportCaughtException';
import EventRow from '#events/components/EventRow.vue';
import type { UIFilter } from '#filters/UIFilter.ts';
import GroupThumbnail from '#thumbnails/GroupThumbnail.vue';
import SegmentedControl from '#inputs/SegmentedControl.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import Spinner from '#Spinner.vue';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import type { NavigationActions } from '#types/NavigationActions.ts';

import { useSwitchableOrganizationPeriod } from '#hooks/useSwitchablePeriod.ts';
import { useAppContext } from '#context/appContext.ts';
import { useEventsObjectFetcher } from '#fetchers/useEventsObjectFetcher.ts';
import { useEventUIFilterBuilders } from '#filters/filterBuilders.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import { useNavigationActions } from '#types/NavigationActions.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useOrganizationManager } from '@stamhoofd/frontend-application/OrganizationManager';
import type { Event, Group, StamhoofdFilter } from '@stamhoofd/structures';
import { SortItemDirection } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, onMounted, ref, watchEffect } from 'vue';
type ObjectType = Event;

const props = defineProps<{
    addGroup: (group: Group, component: NavigationActions) => Promise<void> | void;
}>();

enum Tab {
    Groups = 'Groups',
    Activities = 'Activities',
}

const organizationManager = useOrganizationManager();
const requestOwner = useRequestOwner();
const navigationActions = useNavigationActions();
const organization = useOrganization();
const platform = usePlatform();
const filterBuilders = useEventUIFilterBuilders({ platform: platform.value, organizations: organization.value ? [organization.value] : [], app: useAppContext() });
const selectedUIFilter = ref(null) as Ref<null | UIFilter>;
const { pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders, selectedUIFilter });
const objectFetcher = useEventsObjectFetcher({
    get requiredFilter() {
        return getRequiredFilter();
    },
});

const fetcher = useInfiniteObjectFetcher<ObjectType>(objectFetcher);
fetcher.setSort([{
    key: 'startDate',
    order: SortItemDirection.DESC,
}]);

const groupsTab = {
    id: Tab.Groups,
    label: 'Groepen',
};

const activitiesTab = {
    id: Tab.Activities,
    label: 'Activiteiten',
};

const showOnlyActivities = false;
const tabs = ref(showOnlyActivities ? [activitiesTab] : [groupsTab, activitiesTab]);
const title = showOnlyActivities ? $t('%1IR') : $t('%1IL');

const selectedTab = ref(tabs.value[0].id);

const archivedGroups = ref([]) as Ref<Group[]>;
const loadingGroups = ref(true);

const categoryTree = computed(() => period.value.getCategoryTree({ maxDepth: 1, admin: true, smartCombine: true }));
const searchQuery = ref('');

watchEffect(() => {
    fetcher.setSearchQuery(searchQuery.value);
    const filter = selectedUIFilter.value ? selectedUIFilter.value.build() : null;
    fetcher.setFilter(filter);
});

const { period, switchPeriod: switchPeriodHelper } = useSwitchableOrganizationPeriod();

function switchPeriod(event: MouseEvent) {
    // disable periods outside of the selected year
    switchPeriodHelper(event).catch(reportCaughtException('browser.components.choose_groups_view'));
}

async function selectGroup(group: Group) {
    try {
        await props.addGroup(group, navigationActions);
    } catch (e) {
        Toast.fromError(e).show();
    }
}

onMounted(() => {
    load().catch(reportCaughtException('browser.components.choose_groups_view'));
});

async function load() {
    try {
        archivedGroups.value = await organizationManager.value.loadArchivedGroups({ owner: requestOwner });
    } catch (e) {
        Toast.fromError(e).show();
    }
    loadingGroups.value = false;
}

function getRequiredFilter(): StamhoofdFilter | null {
    const org = organization.value;

    const filters: StamhoofdFilter = {
        groupId: {
            $neq: null,
        },
        startDate: {
            $lte: new Date(),
        },
    };

    // filter on organization tag ids, if organization lvl
    if (org) {
        filters['group'] = {
            $elemMatch: {
                organizationId: org.id,
            },
        };
    }

    return filters;
}

</script>
