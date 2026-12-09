<template>
    <div class="st-view background">
        <STNavigationBar :title="props.customTitle ?? $t(`%1DK`)" />

        <main>
            <h1>
                {{ props.customTitle ?? $t('%1DK') }}
            </h1>
            <p v-if="props.customDescription">
                {{ props.customDescription }}
            </p>
            <p v-else-if="props.members && props.members.length > 0">
                {{ $t('%1GT', { firstName: props.members.map(m => m.patchedMember.firstName).join(', ') }) }}
            </p>
            <p v-else>
                {{ $t(`%1Cz`) }}
            </p>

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
            <hr>

            <div v-for="(group, index) of groupedEmails" :key="group.title" class="container">
                <hr v-if="index > 0">
                <h2>{{ Formatter.capitalizeFirstLetter(group.title) }}</h2>

                <STList>
                    <EmailRow v-for="email of group.emails" :key="email.id" :email="email" @click="onClickEmail(email)" />
                </STList>
            </div>

            <p v-if="errorMessage" class="error-box with-button">
                {{ errorMessage }}

                <button class="button text" type="button" @click="refresh">
                    {{ $t('%Y9') }}
                </button>
            </p>
            <InfiniteObjectFetcherEnd v-else :fetcher="fetcher" :empty-message="$t(`%1ET`)" />
        </main>
    </div>
</template>

<script setup lang="ts">
import { useEmailsObjectFetcher } from '#fetchers/useEmailsObjectFetcher.ts';
import { useAdminEmailFilterBuilders } from '#filters/filterBuilders.ts';
import type { UIFilter } from '#filters/UIFilter.ts';

import { useOrganization } from '#hooks/useOrganization.ts';
import { useVisibilityChange } from '#hooks/useVisibilityChange.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { isSimpleError, isSimpleErrors, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { ComponentWithProperties, defineRoute, NavigationController, useNavigate } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { EmailPreview, PlatformMember, StamhoofdFilter } from '@stamhoofd/structures';
import { isEmptyFilter, LimitedFilteredRequest, SortItemDirection } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref, watchEffect } from 'vue';
import EmailRow from './components/EmailRow.vue';

type ObjectType = EmailPreview;

const props = withDefaults(defineProps<{
    members?: (PlatformMember[]) | null;
    /**
     * Only these emails, e.g. those in a row of the data retention plan.
     */
    customFilter?: StamhoofdFilter | null;
    customTitle?: string | null;
    customDescription?: string | null;
}>(), {
    members: null,
    customFilter: null,
    customTitle: null,
    customDescription: null,
});

const searchQuery = ref('');
const $navigate = useNavigate();
const { presentPositionableSheet } = usePositionableSheet();

const buildFilters = useAdminEmailFilterBuilders();
const filterBuilders = buildFilters();
const organization = useOrganization();
const selectedUIFilter = ref(createDefaultUIFilter()) as Ref<null | UIFilter>;

enum Routes {
    Email = 'bericht',
}

defineRoute({
    name: Routes.Email,
    url: '@id',
    component: async () => (await import('./EmailOverview.vue')).default,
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

const objectFetcher = useEmailsObjectFetcher({
    get requiredFilter() {
        return getRequiredFilter();
    },
});

const fetcher = useInfiniteObjectFetcher<ObjectType>(objectFetcher);
fetcher.sort = [{
    key: 'createdAt',
    order: SortItemDirection.DESC,
}];

const errorMessage = computed(() => {
    if (fetcher.errorState) {
        const errors = fetcher.errorState;

        let simpleErrors!: SimpleErrors;
        if (isSimpleError(errors)) {
            simpleErrors = new SimpleErrors(errors);
        } else if (isSimpleErrors(errors)) {
            simpleErrors = errors;
        } else {
            simpleErrors = new SimpleErrors(new SimpleError({
                code: 'unknown_error',
                message: errors.message,
            }));
        }

        return simpleErrors.getHuman();
    }

    return null;
});

useVisibilityChange(() => {
    fetcher.reset();
});

function refresh() {
    fetcher.reset();
}

const groupedEmails = computed(() => {
    return groupData(fetcher.objects);
});

watchEffect(() => {
    fetcher.setSearchQuery(searchQuery.value);
    const filter = selectedUIFilter.value ? selectedUIFilter.value.build() : null;
    fetcher.setFilter(filter);
});

function blurFocus() {
    (document.activeElement as HTMLElement)?.blur();
}

async function onClickEmail(email: EmailPreview) {
    await $navigate(Routes.Email, { properties: { email } });
}

async function editFilter(event: MouseEvent) {
    if (!filterBuilders) {
        return;
    }
    const filter = selectedUIFilter.value ?? filterBuilders[0].create();
    if (!selectedUIFilter.value) {
        selectedUIFilter.value = filter;
    }

    await presentPositionableSheet(event, {
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('#filters/UIFilterEditor.vue'), {
                    filter,
                }),
            }),
        ],
    });
}

function getRequiredFilter(): StamhoofdFilter | null {
    if (props.customFilter) {
        return props.customFilter;
    }
    if (props.members && props.members.length > 0) {
        return {
            recipients: {
                $elemMatch: {
                    memberId: {
                        $in: props.members.map(m => m.id),
                    },
                },
            },
        };
    }
    return null;
}

function getDefaultStamhoofdFilter(): StamhoofdFilter {
    if (!organization.value) {
        return {
            organizationId: null,
        };
    }
    return null;
}

function createDefaultUIFilter(): UIFilter | null {
    if (props.customFilter || (props.members && props.members.length > 0)) {
        return null;
    }
    const filter = getDefaultStamhoofdFilter();
    return filterBuilders[0].fromFilter(filter);
}

function groupData(emails: EmailPreview[]) {
    const queue: {
        title: string;
        emails: EmailPreview[];
    }[] = [];

    for (const email of emails) {
        const title = dateRangeSuggestions.find(s => email.createdAt >= s.startDate && email.createdAt <= s.endDate)?.name ?? (Formatter.month(email.createdAt) + ' ' + Formatter.year(email.createdAt));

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
