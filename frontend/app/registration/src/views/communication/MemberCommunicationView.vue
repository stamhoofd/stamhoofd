<template>
    <div class="st-view background">
        <STNavigationBar :title="$t(`%1DK`)" />

        <main>
            <h1>
                {{ $t('%1DK') }}
            </h1>

            <STSearchBar v-model="searchQuery">
                <STFilterButton ref="filterButton" :active="filterButtonActive" @click="editFilter" />
            </STSearchBar>
            <ListFilterPills :filter="pillsFilter" @add="editFilter" />
            <hr>

            <div v-for="(group, index) of groupedEmails" :key="group.title" class="container">
                <hr v-if="index > 0">
                <h2>{{ Formatter.capitalizeFirstLetter(group.title) }}</h2>

                <STList>
                    <EmailRow v-for="email of group.emails" :key="email.id" :email="email" @click="onClickEmail(email)" />
                </STList>
            </div>

            <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t(`%1ET`)" :filter-count="activeFilterCount" :unknown-filter="hasUnknownFilter" @clear-filter="clearFilter" />
        </main>
    </div>
</template>

<script setup lang="ts">
import ListFilterPills from '@stamhoofd/components/filters/components/ListFilterPills.vue';
import { useListFilter } from '@stamhoofd/components/filters/components/useListFilter.ts';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STSearchBar from '@stamhoofd/ui/inputs/STSearchBar.vue';
import { defineRoute, useNavigate } from '@stamhoofd/browser-navigation';
import { useUserEmailsObjectFetcher } from '@stamhoofd/components/fetchers/useUserEmailsObjectFetcher.ts';
import { useEmailFilterBuilders } from '@stamhoofd/components/filters/filterBuilders.ts';
import type { UIFilter } from '@stamhoofd/components/filters/UIFilter.ts';

import { useVisibilityChange } from '@stamhoofd/components/hooks/useVisibilityChange.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useInfiniteObjectFetcher } from '@stamhoofd/components/tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '@stamhoofd/components/tables/InfiniteObjectFetcherEnd.vue';
import type { EmailWithRecipients, StamhoofdFilter } from '@stamhoofd/structures';
import { LimitedFilteredRequest, SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watchEffect } from 'vue';
import EmailRow from './components/EmailRow.vue';

type ObjectType = EmailWithRecipients;

const searchQuery = ref('');
const $navigate = useNavigate();

const buildFilters = useEmailFilterBuilders();
const filterBuilders = buildFilters();
const selectedUIFilter = ref(createDefaultUIFilter()) as Ref<null | UIFilter>;
const { pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders, selectedUIFilter });

enum Routes {
    Email = 'bericht',
}

defineRoute({
    name: Routes.Email,
    url: '@id',
    component: async () => (await import('./MemberEmailOverview.vue')).default,
    present: 'popup',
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
                email: events.results[0],
            };
        }
        Toast.error($t('%1D0')).show();
        throw new Error('Email not found');
    },

    propsToParams(props) {
        return {
            params: {
                id: props.email.id,
            },
        };
    },
});

const objectFetcher = useUserEmailsObjectFetcher({
    get requiredFilter() {
        return getRequiredFilter();
    },
});

const fetcher = useInfiniteObjectFetcher<ObjectType>(objectFetcher);
fetcher.sort = [{
    key: 'sentAt',
    order: SortItemDirection.DESC,
}];

useVisibilityChange(() => {
    if (fetcher.objects.length > fetcher.limit) {
        // Do not update when coming back because we would loose scroll position
        return;
    }
    fetcher.reset();
});

const groupedEmails = computed(() => {
    return groupData(fetcher.objects);
});

watchEffect(() => {
    fetcher.setSearchQuery(searchQuery.value);
    const filter = selectedUIFilter.value ? selectedUIFilter.value.build() : null;
    fetcher.setFilter(filter);
});

async function onClickEmail(email: ObjectType) {
    await $navigate(Routes.Email, { properties: { email } });
}

function getRequiredFilter(): StamhoofdFilter | null {
    return null;
}

function getDefaultStamhoofdFilter(): StamhoofdFilter {
    return null;
}

function createDefaultUIFilter(): UIFilter | null {
    const filter = getDefaultStamhoofdFilter();
    return filterBuilders[0].fromFilter(filter);
}

function groupData(emails: ObjectType[]) {
    const queue: {
        title: string;
        emails: ObjectType[];
    }[] = [];

    for (const email of emails) {
        const date = email.sentAt ?? email.createdAt;
        const title = dateRangeSuggestions.find(s => date >= s.startDate && date <= s.endDate)?.name ?? (Formatter.month(date) + ' ' + Formatter.year(date));

        const group = queue[queue.length - 1];
        if (group && group.title === title) {
            group.emails.push(email);
        } else {
            queue.push({ title, emails: [email] });
        }
    }
    return queue;
}

class DateRangeSuggestion {
    name: string;
    startDate: Date;
    endDate: Date;

    constructor({ name, startDate, endDate }: { name: string; startDate: Date; endDate: Date }) {
        this.name = name;
        this.startDate = startDate;
        this.endDate = endDate;
    }
}

const dateRangeSuggestions = buildSuggestions();

function buildSuggestions() {
    const r = [
        new DateRangeSuggestion({
            name: $t('%uT'),
            startDate: Formatter.luxon().startOf('day').toJSDate(),
            endDate: Formatter.luxon().endOf('day').toJSDate(),
        }),

        new DateRangeSuggestion({
            name: $t('%uU'),
            startDate: Formatter.luxon().minus({ day: 1 }).startOf('day').toJSDate(),
            endDate: Formatter.luxon().minus({ day: 1 }).endOf('day').toJSDate(),
        }),

        new DateRangeSuggestion({
            name: $t('%uV'),
            startDate: Formatter.luxon().startOf('week').toJSDate(),
            endDate: Formatter.luxon().endOf('week').toJSDate(),
        }),

        new DateRangeSuggestion({
            name: $t('%uW'),
            startDate: Formatter.luxon().minus({ day: 7 }).startOf('week').toJSDate(),
            endDate: Formatter.luxon().minus({ day: 7 }).endOf('week').toJSDate(),
        }),

        new DateRangeSuggestion({
            name: Formatter.month(Formatter.luxon().startOf('month').toJSDate()),
            startDate: Formatter.luxon().startOf('month').toJSDate(),
            endDate: Formatter.luxon().endOf('month').toJSDate(),
        }),
    ];

    // Start / end times
    // this fixes the auto correct of the date selection inputs
    for (const rr of r) {
        rr.startDate.setHours(0, 0, 0, 0);
        rr.endDate.setHours(23, 59, 59, 0);
    }

    return r;
}

</script>
