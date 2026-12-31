<template>
    <div id="settings-view" class="st-view background">
        <STNavigationBar :title="$t(`%uB`)">
            <template #right>
                <template v-if="canCreateSomeEvent">
                    <button v-if="$isMobile" type="button" class="button icon add" @click="addEvent()" />
                    <button v-else type="button" class="button navigation selected" @click="addEvent()">
                        <span class="icon add" />
                        <span>{{ $t('%SN') }}</span>
                    </button>
                </template>
            </template>
        </STNavigationBar>

        <main>
            <h1>
                {{ $t('%uB') }}
            </h1>

            <STSearchBar v-model="searchQuery">
                <STFilterButton ref="filterButton" :active="filterButtonActive" @click="editFilter" />
            </STSearchBar>
            <ListFilterPills :filter="pillsFilter" @add="editFilter" />

            <ScrollableSegmentedControl v-model="selectedYear" :items="years" :labels="yearLabels" />

            <template v-if="selectedYear === null && suggestionsGroup">
                <Checkbox v-model="addSuggestions">
                    {{ $t('%b1') }} {{ suggestionsGroup.settings.name }}
                </Checkbox>

                <hr>
            </template>

            <div v-for="(group, index) of groupedEvents" :key="group.title" class="container">
                <hr v-if="index > 0">
                <h2>{{ Formatter.capitalizeFirstLetter(group.title) }}</h2>

                <STList>
                    <EventRow v-for="event of group.events" :key="event.id" :event="event" @click="onClickEvent(event)" />
                </STList>
            </div>

            <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t(`%KD`)" :filter-count="activeFilterCount" :unknown-filter="hasUnknownFilter" @clear-filter="clearFilter" />
        </main>
    </div>
</template>

<script setup lang="ts">
import ListFilterPills from '#filters/components/ListFilterPills.vue';
import { useListFilter } from '#filters/components/useListFilter.ts';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STSearchBar from '@stamhoofd/ui/inputs/STSearchBar.vue';
import { reportCaughtException } from '#errors/reportCaughtException';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useAppContext } from '#context/appContext.ts';
import { useEventsObjectFetcher } from '#fetchers/useEventsObjectFetcher.ts';
import { useEventTypes } from '#hooks/useEventTypes.ts';
import { defineRoute, useNavigate, usePresent } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter, StamhoofdMagicRelationFilter } from '@stamhoofd/structures';
import { Event, GroupType, LimitedFilteredRequest, TranslatedString } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watch, watchEffect } from 'vue';
import { useEventUIFilterBuilders } from '../filters/filterBuilders';
import type { UIFilter } from '../filters/UIFilter';
import { useUIFilterInUrl } from '../filters/useUIFilterInUrl';

import { useAuth } from '#hooks/useAuth.ts';
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import ScrollableSegmentedControl from '../inputs/ScrollableSegmentedControl.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import EventRow from './components/EventRow.vue';
import { useEventPermissions } from './composables/useEventPermissions';
import { getNewEventDates, getUpcomingEventsFilter } from './manageEventsDates';

type ObjectType = Event;

const searchQuery = ref('');
const present = usePresent();

const selectedYear = ref(null) as Ref<number | null>;
const years = computed(() => {
    const currentYear = Formatter.year(new Date());
    return [null, currentYear, currentYear - 1, currentYear - 2];
});
const user = useUser();
const organization = useOrganization();
const platform = usePlatform();
const eventTypes = useEventTypes();
const $navigate = useNavigate();
const auth = useAuth();
const eventPermissions = useEventPermissions();

const filterBuilders = useEventUIFilterBuilders({ platform: platform.value, organizations: organization.value ? [organization.value] : [], app: useAppContext() });
const selectedUIFilter = ref(createDefaultUIFilter()) as Ref<null | UIFilter>;
// Before useUIFilterInUrl: a filter from the URL is not the default filter of the list
const { pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders, selectedUIFilter });
useUIFilterInUrl(selectedUIFilter, filterBuilders);

const yearLabels = computed(() => {
    return years.value.map((y) => {
        if (y === null) {
            return $t('%yb');
        }
        return y.toString();
    });
});

const canCreateSomeEvent = computed(() => eventPermissions.canCreateSome());

enum Routes {
    Event = 'activiteit',
}

defineRoute({
    name: Routes.Event,
    url: '@id',
    component: async () => (await import('./EventOverview.vue')).default,
    params: {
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
                onSaveDuplicate: onSaveDuplicateEvent,
            };
        }
        Toast.error($t('%yc')).show();
        throw new Error('Event not found');
    },

    propsToParams(props) {
        return {
            params: {
                id: props.event.id,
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

const addSuggestions = ref(false);
const suggestedGroups = computed(() => {
    const u = user.value;
    if (!u || !u.memberId) {
        return [];
    }
    const member = u.members.members.find(m => m.id === u.memberId);
    if (!member) {
        return [];
    }

    const responsibilities = member.responsibilities.filter(r => r.isActive && !!r.groupId);
    const groups = [organization.value, ...u.members.organizations].flatMap(o => o?.period.groups ?? []);
    return groups.filter(g => g.settings.defaultEventTime && responsibilities.some(r => r.groupId === g.id));
});
const suggestionsGroup = ref(suggestedGroups.value[0]) ?? null;

const fillEventsUntil = computed(() => {
    const fetcherLastDate = fetcher.objects[fetcher.objects.length - 1]?.startDate;

    if (fetcher.hasMoreObjects) {
        return fetcherLastDate ?? new Date();
    }

    const fillUntil = Formatter.luxon(new Date()).plus({ months: 2 }).endOf('month').toJSDate();

    return new Date(Math.max(fillUntil.getTime(), fetcherLastDate?.getTime() ?? 0));
});

const dayOfWeekSuggestion = 7; // Sunday

const eventSuggestions = computed(() => {
    if (!addSuggestions.value || selectedYear.value !== null) {
        return [];
    }

    let pointer = Formatter.luxon(new Date());
    const end = Formatter.luxon(fillEventsUntil.value);
    const suggestions: Event[] = [];

    // Find next sunday (dayOfWeekSuggestion)

    while (pointer < end) {
        pointer = pointer.plus({ days: 1 });

        if (pointer.weekday === dayOfWeekSuggestion) {
            // Found next sunday
            suggestions.push(
                Event.create({
                    id: '',
                    name: TranslatedString.create($t('%yd')),
                    startDate: pointer.toJSDate(),
                    endDate: pointer.toJSDate(),
                }),
            );
        }
    }

    return suggestions;
});

const filledEvents = computed(() => {
    const added = eventSuggestions.value.filter((e) => {
        for (const event of fetcher.objects) {
            if (Formatter.dateIso(event.startDate) === Formatter.dateIso(e.startDate)) {
                return false;
            }
        }
        return true;
    });

    return [...fetcher.objects, ...added].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
});

const groupedEvents = computed(() => {
    return Event.group(filledEvents.value);
});

watchEffect(() => {
    fetcher.setSearchQuery(searchQuery.value);
    const filter = selectedUIFilter.value ? selectedUIFilter.value.build() : null;
    fetcher.setFilter(filter);
});

async function addEvent(template?: Event) {
    if (eventTypes.value.length === 0) {
        if (auth.hasFullPlatformAccess()) {
            Toast.error($t('%ZgA')).show();
        } else {
            Toast.error($t('%ye')).show();
        }
        return;
    }

    const event = (template?.clone() ?? Event.create({}));
    event.id = Event.create({}).id;
    event.organizationId = organization.value?.id ?? null;

    const { startDate, endDate } = getNewEventDates(template?.startDate);
    event.startDate = startDate;
    event.endDate = endDate;

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditEventView.vue'), {
                event,
                isNew: true,
                fillTypeDefaults: true,
                callback: () => {
                    fetcher.reset();
                    onClickEvent(event).catch(reportCaughtException('browser.components.manage_events_view'));
                    if (organization.value) {
                        organization.value.hasFutureEvents = true;
                    }
                },
            }),
        ],
    });
}

async function onClickEvent(event: Event) {
    if (!event.id) {
        // Create a new one
        return await addEvent(event);
    }

    await $navigate(Routes.Event, { properties: { event, onSaveDuplicate: onSaveDuplicateEvent } });
}

async function onSaveDuplicateEvent(event: Event) {
    fetcher.reset();
    await onClickEvent(event);
}

function getRequiredFilter(): StamhoofdFilter | null {
    const org = organization.value;

    const andFilters: StamhoofdFilter[] = [];

    // filter on start date
    if (selectedYear.value === null) {
        andFilters.push(getUpcomingEventsFilter());
    } else {
        andFilters.push(
            {
                startDate: {
                    $gte: new Date(selectedYear.value, 0, 1),
                },
            },
            {
                startDate: {
                    $lt: new Date(selectedYear.value + 1, 0, 1),
                },
            },
        );
    }

    // filter on organization tag ids, if organization lvl
    if (org) {
        andFilters.push({
            $or: [
                {
                    organizationTagIds: {
                        $in: [null, ...org.meta.tags],
                    },
                }, {
                    group: {
                        organizationId: org.id,
                    },
                },
            ],
        });

        andFilters.push({
            $or: [
                {
                    organizationId: org.id,
                },
                {
                    $and: [
                        {
                            organizationId: null,
                        },
                        {
                            $or: [
                                {
                                    'meta.visible': true,
                                },
                                {
                                    group: {
                                        organizationId: org.id,
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        });
    }

    if (andFilters.length === 1) {
        return andFilters[0];
    }

    return {
        $and: andFilters,
    };
}

function getDefaultStamhoofdFilter(): StamhoofdFilter {
    let groupIds: StamhoofdMagicRelationFilter[] | undefined = undefined;
    let organizationTagIds: (string | null)[] | undefined = undefined;
    const isOrganizationScope = organization.value !== null;

    // // only show events for groups where user can edit event for if organization scope
    if (isOrganizationScope) {
        const groupsToFilterEventsOn = eventPermissions.groupsToFilterEventsOn();
        if (groupsToFilterEventsOn) {
            // With their names, because the filter can't show ids only
            groupIds = [
                { $: '$rel', type: GroupType.Membership, name: $t('%1FW'), value: null },
                ...groupsToFilterEventsOn.map((id): StamhoofdMagicRelationFilter => ({
                    $: '$rel',
                    name: organization.value?.period.groups.find(g => g.id === id)?.settings.name.toString() ?? $t('%wS'),
                    value: id,
                })),
            ];
        }
    } else {
        // only show events for organizations with tag where user can edit event for if platform scope
        const tagsToFilterEventsOn = eventPermissions.tagsToFilterEventsOn();
        if (tagsToFilterEventsOn) {
            organizationTagIds = tagsToFilterEventsOn;
        }
    }

    if (groupIds === undefined && organizationTagIds === undefined) {
        return null;
    }

    const filter: StamhoofdFilter = {};

    if (groupIds) {
        filter.groupIds = {
            $in: groupIds,
        };
    }

    if (organizationTagIds) {
        filter.organizationTagIds = {
            $in: organizationTagIds,
        };
    }

    const eventResourceFilters = eventPermissions.eventResourceFilters();

    if (eventResourceFilters === null) {
        return null;
    }

    if (eventResourceFilters.length > 0) {
        return {
            $or: [filter, ...eventResourceFilters],
        };
    }

    return filter;
}

function createDefaultUIFilter(): UIFilter | null {
    const filter = getDefaultStamhoofdFilter();
    return filterBuilders.value[0].fromFilter(filter);
}

useGlobalEventListener('event-deleted', async () => {
    fetcher.reset();
});

watch(selectedYear, () => {
    fetcher.reset();
});

</script>
