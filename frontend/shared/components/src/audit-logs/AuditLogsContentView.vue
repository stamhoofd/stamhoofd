<template>
    <div id="settings-view" class="st-view background">
        <STNavigationBar :title="$t(`%GY`)" />

        <main>
            <h1>
                {{ $t('%GY') }}
            </h1>
            <p>{{ $t('%ZN') }}</p>

            <div class="input-with-buttons">
                <div>
                    <div class="split-inputs">
                        <STInputBox error-fields="startDate" :error-box="errors.errorBox" :title="$t(`%5M`)">
                            <DateSelection v-model="startDate" :time="{hours: 0, minutes: 0, seconds: 0}" :required="false" :placeholder="$t(`%ZP`)" />
                        </STInputBox>

                        <STInputBox error-fields="endDate" :error-box="errors.errorBox" :title="$t(`%3w`)">
                            <DateSelection v-model="endDate" :time="{hours: 23, minutes: 59, seconds: 59}" :required="false" :placeholder="$t(`%ZQ`)" />
                        </STInputBox>
                    </div>

                    <p class="style-description-small">
                        {{ $t('%ZO') }} <span v-for="(suggestion, index) in dateRangeSuggestions" :key="suggestion.name">
                            <button type="button" class="inline-link" :class="isSuggestionSelected(suggestion) ? {secundary: false} : {secundary: true}" @click="selectSuggestion(suggestion)">
                                {{ suggestion.name }}
                            </button><template v-if="index < dateRangeSuggestions.length - 1">, </template>
                        </span>
                    </p>
                </div>
                <div>
                    <STFilterButton ref="filterButton" :active="filterButtonActive" @click="editFilter" />
                </div>
            </div>
            <ListFilterPills :filter="pillsFilter" @add="editFilter" />

            <hr>
            <div v-for="(group, index) of groupedLogs" :key="group.title" class="container">
                <hr v-if="index > 0">
                <h2>{{ Formatter.capitalizeFirstLetter(group.title) }}</h2>

                <STList>
                    <AuditLogRow v-for="log of group.logs" :key="log.id" :log="log" :custom-renderers="customRenderers" :open-logs="openLogs" />
                </STList>
            </div>

            <InfiniteObjectFetcherEnd :fetcher="fetcher" :empty-message="$t(`%ZR`)" :filter-count="activeFilterCount" :unknown-filter="hasUnknownFilter" @clear-filter="clearFilter" />
        </main>
    </div>
</template>

<script setup lang="ts">
import ListFilterPills from '#filters/components/ListFilterPills.vue';
import { useListFilter } from '#filters/components/useListFilter.ts';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import DateSelection from '#inputs/DateSelection.vue';
import { useOrganization } from '#hooks/useOrganization.ts';
import { useVisibilityChange } from '#hooks/useVisibilityChange.ts';
import type { AuditLog, StamhoofdFilter } from '@stamhoofd/structures';
import { mergeFilters } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onActivated, ref, watch } from 'vue';
import { useErrors } from '../errors/useErrors';
import { useAuditLogsObjectFetcher } from '#fetchers/useAuditLogsObjectFetcher.ts';
import { getPlatformAuditLogDefaultFilter, useAuditLogUIFilterBuilders } from '../filters/filterBuilders';
import type { UIFilter } from '../filters/UIFilter';
import { useUIFilterInUrl } from '../filters/useUIFilterInUrl';

import { useInfiniteObjectFetcher } from '#tables/classes/InfiniteObjectFetcher.ts';
import InfiniteObjectFetcherEnd from '#tables/InfiniteObjectFetcherEnd.vue';
import AuditLogRow from './components/AuditLogRow.vue';
import type { AuditLogCustomRenderers } from './components/RenderTextComponent';

type ObjectType = AuditLog;

const props = withDefaults(
    defineProps<{
        objectIds?: string[] | null;
        customRenderers?: AuditLogCustomRenderers;
        openLogs: (objectId: string) => Promise<void>;
    }>(), {
        objectIds: null,
        customRenderers: undefined,
    });

const organization = useOrganization();
// The audit log of the admin panel starts with the logs of the platform itself, in a filter that can be removed
const isPlatformLog = !props.objectIds && !organization.value;
const filterBuilders = useAuditLogUIFilterBuilders({ withOrganizationFilter: isPlatformLog });
const selectedUIFilter = ref(isPlatformLog ? filterBuilders[0].fromFilter(getPlatformAuditLogDefaultFilter()) : null) as Ref<null | UIFilter>;
// Before useUIFilterInUrl: a filter from the URL is not the default filter of the list
const { pillsFilter, activeFilterCount, hasUnknownFilter, filterButtonActive, editFilter, clearFilter } = useListFilter({ filterBuilders, selectedUIFilter });
useUIFilterInUrl(selectedUIFilter, filterBuilders);
const startDate = ref(null) as Ref<Date | null>;
const endDate = ref(null) as Ref<Date | null>;
const errors = useErrors();

function getRequiredFilter(): StamhoofdFilter | null {
    if (props.objectIds) {
        return { objectId: { $in: props.objectIds } };
    }
    if (organization.value) {
        return { organizationId: organization.value.id };
    }
    return null;
}

const objectFetcher = useAuditLogsObjectFetcher({
    requiredFilter: getRequiredFilter(),
});

const fetcher = useInfiniteObjectFetcher<ObjectType>(objectFetcher);

const groupedLogs = computed(() => {
    return groupLogs(fetcher.objects);
});

useVisibilityChange(() => {
    fetcher.reset();
});

onActivated(() => {
    fetcher.reset();
});

watch(() => {
    let filter = selectedUIFilter.value ? selectedUIFilter.value.build() : null;
    if (startDate.value) {
        filter = mergeFilters([
            filter,
            { createdAt: { $gte: startDate.value } },
        ]);
    }
    if (endDate.value) {
        filter = mergeFilters([
            filter,
            { createdAt: { $lte: endDate.value } },
        ]);
    }
    return filter;
}, (filter) => {
    console.log('Set filter in UI', JSON.stringify(filter, undefined, 2));
    fetcher.setFilter(filter);
}, { immediate: true });

function groupLogs(logs: AuditLog[]) {
    const queue: {
        title: string;
        logs: AuditLog[];
    }[] = [];

    for (const log of logs) {
        const title = dateRangeSuggestions.find(s => log.createdAt >= s.startDate && log.createdAt <= s.endDate)?.name ?? (Formatter.month(log.createdAt) + ' ' + Formatter.year(log.createdAt));

        const group = queue[queue.length - 1];
        if (group && group.title === title) {
            group.logs.push(log);
        } else {
            queue.push({ title, logs: [log] });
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

function selectSuggestion(suggestion: DateRangeSuggestion) {
    startDate.value = suggestion.startDate;
    endDate.value = suggestion.endDate;
}

function isSuggestionSelected(suggestion: DateRangeSuggestion) {
    if (!startDate.value || !endDate.value) {
        return false;
    }
    return Formatter.dateIso(startDate.value) === Formatter.dateIso(suggestion.startDate) && Formatter.dateIso(endDate.value) === Formatter.dateIso(suggestion.endDate);
}

</script>
