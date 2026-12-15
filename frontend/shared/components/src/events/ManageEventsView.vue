<template>
    <div id="settings-view" class="st-view background">
        <STNavigationBar :title="$t(`%uB`)">
            <template #right>
                <template v-if="canWriteSomeEvent">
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

            <div class="input-with-buttons">
                <div>
                    <form class="input-icon-container icon search small gray" @submit.prevent="blurFocus">
                        <input v-model="searchQuery" class="input" name="search" type="search" inputmode="search" enterkeyhint="search" autocorrect="off" autocomplete="off" :spellcheck="false" autocapitalize="off" :placeholder="$t(`%KC`)">
                    </form>
                </div>
                <div>
                    <button type="button" class="button text" @click="editFilter">
                        <span class="icon filter" />
                        <span class="hide-small">{{ $t('%2J') }}</span>
                        <span v-if="!isEmptyFilter(fetcher.baseFilter)" class="icon dot primary" />
                    </button>
                </div>
            </div>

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

            <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t(`%KD`)" />
        </main>
    </div>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useAppContext } from '#context/appContext.ts';
import { useEventsObjectFetcher } from '#fetchers/useEventsObjectFetcher.ts';
import { useEventTypes } from '#hooks/useEventTypes.ts';
import { ComponentWithProperties, defineRoute, NavigationController, useNavigate, usePresent } from '@stamhoofd/browser-navigation';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import { Event, isEmptyFilter, LimitedFilteredRequest } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watch, watchEffect } from 'vue';
import { useEventUIFilterBuilders } from '../filters/filterBuilders';
import type { UIFilter } from '../filters/UIFilter';

import { useAuth } from '#hooks/useAuth.ts';
import { useGlobalEventListener } from '#hooks/useGlobalEventListener.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import ScrollableSegmentedControl from '../inputs/ScrollableSegmentedControl.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import EventRow from './components/EventRow.vue';
import { useEventPermissions } from './composables/useEventPermissions';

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
const { presentPositionableSheet } = usePositionableSheet();
const auth = useAuth();
const eventPermissions = useEventPermissions();

const filterBuilders = useEventUIFilterBuilders({ platform: platform.value, organizations: organization.value ? [organization.value] : [], app: useAppContext() });
const selectedUIFilter = ref(createDefaultUIFilter()) as Ref<null | UIFilter>;

const yearLabels = computed(() => {
    return years.value.map((y) => {
        if (y === null) {
            return $t('%yb');
        }
        return y.toString();
    });
});

const canWriteSomeEvent = computed(() => eventPermissions.canWriteSome());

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
                    name: $t('%yd'),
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

function blurFocus() {
    (document.activeElement as HTMLElement)?.blur();
}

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

    const defaultStartDate = Formatter.luxon().plus({ days: 1 }).set({ hour: 12, minute: 0, second: 0, millisecond: 0 });
    const defaultEndDate = Formatter.luxon().plus({ days: 1 }).set({ hour: 14, minute: 0, second: 0, millisecond: 0 });

    event.startDate = defaultStartDate.toJSDate();
    event.endDate = defaultEndDate.toJSDate();

    await present({
        modalDisplayStyle: 'popup',
        components: [
            AsyncComponent(() => import('./EditEventView.vue'), {
                event,
                isNew: true,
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

async function editFilter(event: MouseEvent) {
    if (!filterBuilders.value) {
        return;
    }
    const filter = selectedUIFilter.value ?? filterBuilders.value[0].create();
    if (!selectedUIFilter.value) {
        selectedUIFilter.value = filter;
    }

    await presentPositionableSheet(event, {
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('../filters/UIFilterEditor.vue'), {
                    filter,
                }),
            }),
        ],
    });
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
        const d = new Date();
        d.setHours(0, 0, 0, 0);

        andFilters.push({
            startDate: {
                $gt: d,
            },
        });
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
    let groupIds: (string | null)[] | undefined = undefined;
    let organizationTagIds: (string | null)[] | undefined = undefined;
    const isOrganizationScope = organization.value !== null;

    // // only show events for groups where user can edit event for if organization scope
    if (isOrganizationScope) {
        const groupsToFilterEventsOn = eventPermissions.groupsToFilterEventsOn();
        if (groupsToFilterEventsOn) {
            groupIds = [null, ...groupsToFilterEventsOn];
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
