<template>
    <STView class="compare-attendances-view" fill :title="$t('Aanwezigheden')" data-testid="compare-attendances-view">
        <template #navigation-right>
            <STButton v-tooltip="$t('%Gc')" class="navigation" variant="icon" icon="file-excel" :label="$t('%Gc')" :loading="isExporting" :disabled="isEmpty || !!errorBox" data-testid="export-attendances" @click="exportToExcel" />
        </template>
        <template #title>
            <STTitle>
                {{ $t('Aanwezigheden') }}
                <template #suffix>
                    {{ getMemberCountText(members.length) }}
                </template>
            </STTitle>
        </template>
        <STSegmentedControl v-model="tab" class="tabs" :items="[Tab.Timeline, Tab.Summary]" :labels="[$t('Tijdlijn'), $t('Samenvatting')]" margin="none" />
        <div class="filter">
            <UIFilterPills v-if="filter.filters.length" :filter="filter" :clearable="false" @add="addFilter" />
            <STFilterButton v-else @click="addFilter" />
        </div>
        <STErrorsDefault :error-box="errorBox" />
        <STMessageBox v-if="isEmpty">
            {{ $t('Geen aanwezigheden gevonden met deze filters.') }}
        </STMessageBox>
        <STStatusGrid v-else-if="tab === Tab.Timeline" class="grid" :rows="people" :columns="columns" :get-status="getStatus" :rows-label="$t('Naam')" :loading="!!next && !errorBox" rows-selectable @reach-end="loadMore" @select="showMenu" @select-row="openMember($event.id)">
            <template #left="{ row }">
                <AttendanceThumbnail class="picture" :person="row" />
            </template>
        </STStatusGrid>
        <div v-else class="summary">
            <LoadingBox v-if="!totals && !errorBox" />
            <AttendanceTotalsList v-if="totals" :people="people" :totals="totals" @select="openMember" />
        </div>
    </STView>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import LoadingBox from '#containers/LoadingBox.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import UIFilterPills from '#filters/components/UIFilterPills.vue';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { Request } from '@stamhoofd/common-networking';
import type { PlatformMember } from '@stamhoofd/structures';
import type { EventAttendanceResults } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceChange, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSegmentedControl from '@stamhoofd/ui/inputs/STSegmentedControl.vue';
import STStatusGrid from '@stamhoofd/ui/layout/STStatusGrid.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { askReason } from './askAttendanceReason.ts';
import { getMemberCountText, getResultOptions, getResultStatus } from './attendanceStatus.ts';
import AttendanceThumbnail from './AttendanceThumbnail.vue';
import AttendanceTotalsList from './AttendanceTotalsList.vue';
import { useAttendanceComparison } from './useAttendanceComparison.ts';
import { useAttendanceFilter } from './useAttendanceFilter.ts';
import { useAttendanceTotals } from './useAttendanceTotals.ts';
import { createResultChange } from './useEventAttendances.ts';

enum Tab {
    Timeline = 'Timeline',
    Summary = 'Summary',
}

const props = defineProps<{
    members: PlatformMember[];
}>();

const showPictures = useFeatureFlagComputed(profilePictureFeatureFlag);
/** Changes after editing a member */
const people = computed(() => props.members.map(({ id, patchedMember: { details } }) => ({
    id,
    firstName: details.firstName,
    lastName: details.lastName,
    title: details.firstName,
    description: details.lastName,
    picture: showPictures.value ? details.profilePicture : null,
})).sort((a, b) => a.firstName.localeCompare(b.firstName) || a.lastName.localeCompare(b.lastName)));

const present = usePresent();
const { filter, addFilter } = useAttendanceFilter();
const tab = ref(Tab.Timeline);
const memberIds = props.members.map(m => m.id);
const { events, next, error: timelineError, reset, loadMore, refresh: refreshTimeline, change, fetchAll } = useAttendanceComparison(memberIds);
const { totals, error: totalsError, load: loadTotals, fetchTotals } = useAttendanceTotals(memberIds);
const errorBox = computed(() => {
    const error = tab.value === Tab.Timeline ? timelineError.value : totalsError.value;
    return error ? new ErrorBox(error) : null;
});
const isTimelineEmpty = computed(() => !events.value.length && !next.value);
const isEmpty = computed(() => tab.value === Tab.Timeline ? isTimelineEmpty.value : !!totals.value && [...totals.value.values()].every(t => !t.total));

/** The filter each tab was loaded with: a tab only loads when it is open. */
const loadedFilters = new Map<Tab, string>();
watch([tab, () => JSON.stringify(filter.build())], load, { immediate: true });

async function load() {
    const built = filter.build();
    const key = JSON.stringify(built);
    // Opening a tab again after an error tries again
    if (loadedFilters.get(tab.value) === key && !errorBox.value) {
        return;
    }
    const isFirst = loadedFilters.size === 0;
    loadedFilters.set(tab.value, key);
    if (tab.value === Tab.Summary) {
        await loadTotals(built);
        return;
    }
    await reset(built);
    if (isFirst && isTimelineEmpty.value && !timelineError.value && JSON.stringify(filter.build()) === key) {
        // Nothing yet in the current period, so show what there is
        filter.filters = [];
    }
}

/** Counts again now when the summary is open, or the next time it opens. */
async function refreshTotals() {
    loadedFilters.delete(Tab.Summary);
    if (tab.value === Tab.Summary) {
        await load();
    }
}

let isClosed = false;
onBeforeUnmount(() => {
    isClosed = true;
});

const isExporting = ref(false);
/** Everything with the current filter, also what the timeline did not load yet. */
async function exportToExcel() {
    if (isExporting.value) {
        return;
    }
    isExporting.value = true;
    try {
        const built = filter.build();
        const [{ exportAttendancesToExcel }, events, totals] = await Promise.all([
            import('./exportAttendancesToExcel.ts'),
            fetchAll(built),
            fetchTotals(built),
        ]);
        await exportAttendancesToExcel({ people: people.value, events, totals });
    } catch (e) {
        // A request that waits to try again fails later, when the view is already closed
        if (!isClosed && !Request.isAbortError(e as Error)) {
            Toast.fromError(e).show();
        }
    }
    isExporting.value = false;
}

const columns = computed(() => events.value.map((event, index) => {
    const { day, month, year } = Formatter.luxon(event.startDate);
    // Once per month: the year barely fits next to every month
    const previous = index > 0 ? Formatter.luxon(events.value[index - 1].startDate) : null;
    const showYear = year !== Formatter.luxon().year && (previous?.month !== month || previous.year !== year);
    return {
        id: event.id,
        title: day.toString(),
        description: Formatter.monthShort(month) + (showYear ? ` '${year.toString().slice(2)}` : ''),
        tooltip: event.name + ' · ' + Formatter.dateRange(event.startDate, event.endDate),
        isSelectable: event.canEdit,
        event,
    };
}));

/** In a popup above the comparison. The arrows go through the members in the same order. */
async function openMember(id: string) {
    const getRelative = (current: PlatformMember, offset: number) => {
        const other = people.value[people.value.findIndex(p => p.id === current.id) + offset];
        return other ? getMember(other.id) : null;
    };
    await present({
        components: [new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('#members/MemberSegmentedView.vue'), {
                member: getMember(id),
                getNext: (current: PlatformMember) => getRelative(current, 1),
                getPrevious: (current: PlatformMember) => getRelative(current, -1),
            }),
            // The attendance can be corrected there
            onVnodeUnmounted: () => {
                void refreshTimeline();
                void refreshTotals();
            },
        })],
        modalDisplayStyle: 'popup',
    });
}

function getMember(id: string) {
    return props.members.find(m => m.id === id)!;
}

type Person = typeof people.value[number];
type Column = typeof columns.value[number];

function getStatus(person: Person, { event }: Column) {
    const result = event.results.get(person.id);
    return result ? getResultStatus(result) : null;
}

async function showMenu(person: Person, { event, tooltip }: Column, button: HTMLElement) {
    const current = event.results.get(person.id);
    await new ContextMenu([
        getResultOptions().map(({ value, label }) => new ContextMenuItem({
            name: label,
            selected: value === current,
            action: async () => await setResult(person, event, value),
        })),
        current === AttendanceResult.Present
            ? []
            : [new ContextMenuItem({
                    name: event.reasons.has(person.id) ? $t('Reden bekijken of wijzigen') : $t('Reden invullen'),
                    icon: 'edit',
                    action: () => askReasonOf(person, event),
                })],
        // Without a mouse there is no tooltip
    ]).show({ button, header: { title: tooltip } });
}

async function setResult(person: Person, event: EventAttendanceResults, result: AttendanceResult) {
    try {
        const isChanged = await save(event, createResultChange({ id: person.id, answer: null }, result));
        if (isChanged && result === AttendanceResult.Excused) {
            askReasonOf(person, event);
        }
    } catch (error) {
        Toast.fromError(error).show();
    }
}

function askReasonOf(person: Person, event: EventAttendanceResults) {
    askReason($t('Waarom was {name} er niet bij?', { name: person.firstName }), event.reasons.get(person.id) ?? null, {
        save: async (reason) => {
            await save(event, AttendanceChange.create({ memberId: person.id, reason }));
        },
    });
}

async function save(event: EventAttendanceResults, attendanceChange: AttendanceChange) {
    const isChanged = await change(event.id, attendanceChange);
    void refreshTotals();
    return isChanged;
}
</script>

<style scoped lang="scss">
.compare-attendances-view {
    --st-popup-width: min(1100px, 100vw - 80px);
}

.tabs {
    flex: none;
    margin-bottom: 14px;
}

.filter {
    display: flex;
    align-items: center;
    min-height: 34px;
    flex: none;
    margin: 0 0 8px;
}

.summary {
    flex: 1;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    margin: 0 calc(-1 * var(--st-horizontal-padding, 40px));
    padding: 0 var(--st-horizontal-padding, 40px) max(15px, var(--st-safe-area-bottom, 0px));
}

.grid {
    --st-status-grid-padding: var(--st-horizontal-padding, 40px);

    flex: 1;
    min-height: 0;
    margin: 0 calc(-1 * var(--st-horizontal-padding, 40px));
}

.picture {
    --block-width: 28px;
}
</style>
