<template>
    <div class="container" data-testid="member-attendance-tab">
        <STErrorsDefault :error-box="errors.errorBox" />
        <LoadingBox v-if="!attendances && !errors.errorBox" />
        <template v-if="attendances">
            <div class="filter">
                <UIFilterPills v-if="filter.filters.length" :filter="filter" :clearable="false" @add="addFilter" />
                <STFilterButton v-else @click="addFilter" />
            </div>
            <STMessageBox v-if="!filtered.length">
                {{ attendances.length ? $t('Geen aanwezigheden gevonden met deze filters.') : $t('Er zijn nog geen aanwezigheden opgenomen voor dit lid.') }}
            </STMessageBox>
            <template v-else>
                <STProportionBar class="proportions" :value="count(AttendanceResult.Present)" :title="$t('van de {total} keer aanwezig', { total: filtered.length.toString() })" :items="proportions" />
                <STList>
                    <STListItem v-for="attendance of filtered" :key="attendance.id" selectable left-align="center" right-layout="stack" data-testid="member-attendance" @click="open(attendance)">
                        <template #left>
                            <STStatusIcon :icon="getResultStatus(attendance.result).icon" :variant="getResultStatus(attendance.result).variant" />
                        </template>
                        <STListItemTitle :title="attendance.name" />
                        <STSecondaryText :label="getDescription(attendance)" />
                        <template #right>
                            <STSecondaryText :label="getResultStatus(attendance.result).label" />
                            <STListItemArrow />
                        </template>
                    </STListItem>
                </STList>
            </template>
        </template>
    </div>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import LoadingBox from '#containers/LoadingBox.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useEventsObjectFetcher } from '#fetchers/useEventsObjectFetcher.ts';
import UIFilterPills from '#filters/components/UIFilterPills.vue';
import { filterSheetWidth } from '#filters/components/useEditFilterInGroup.ts';
import { DateFilterBuilder } from '#filters/DateUIFilter.ts';
import type { GroupUIFilter } from '#filters/GroupUIFilter.ts';
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '#filters/MultipleChoiceUIFilter.ts';
import { useRegistrationPeriodsRelationFetcher } from '#filters/relation-fetchers/useRegistrationPeriodsRelationFetcher.ts';
import { RelationFilterBuilder } from '#filters/RelationUIFilter.ts';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PlatformMember } from '@stamhoofd/structures';
import { baseInMemoryFilterCompilers, compileToInMemoryFilter, createInMemoryFilterCompiler, FilterWrapperMarker, LimitedFilteredRequest } from '@stamhoofd/structures';
import { AttendanceAnswer, AttendanceResult, MemberAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { getEventTypes } from '@stamhoofd/structures/helpers/getEventTypes.js';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STProportionBar from '@stamhoofd/ui/feedback/STProportionBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STStatusIcon from '@stamhoofd/ui/typography/STStatusIcon.vue';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, reactive, ref, watch } from 'vue';
import { getAnswerStatus, getResultStatus } from './attendanceStatus.ts';

const props = defineProps<{
    member: PlatformMember;
}>();

const context = useContext();
const organization = useOrganization();
const platform = usePlatform();
const owner = useRequestOwner();
const errors = useErrors();
const present = usePresent();
const eventsFetcher = useEventsObjectFetcher();
const attendances = ref(null) as Ref<MemberAttendance[] | null>;

watch(() => props.member.id, async () => {
    attendances.value = null;
    await load();
}, { immediate: true });

async function load() {
    const id = props.member.id;
    errors.errorBox = null;
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/organization/members/${id}/attendances`,
            decoder: new ArrayDecoder(MemberAttendance as Decoder<MemberAttendance>),
            shouldRetry: false,
            owner,
        });
        if (id === props.member.id) {
            attendances.value = response.data;
        }
    } catch (error) {
        if (!Request.isAbortError(error)) {
            errors.errorBox = new ErrorBox(error);
        }
    }
}

const eventTypes = getEventTypes({ platform: platform.value, organization: organization.value });
const periodBuilder = new RelationFilterBuilder<string>({ name: $t('%7Z'), icon: 'date-range', key: 'periodId', relationFetcher: useRegistrationPeriodsRelationFetcher(), viewProperties: { searchEnabled: false } });
const builder = new GroupUIFilterBuilder({
    builders: [
        periodBuilder,
        new StringFilterBuilder({ name: $t('%1Os'), icon: 'text-style', key: 'name' }),
        new MultipleChoiceFilterBuilder({
            name: $t('%Ay'),
            icon: 'event',
            allowCreation: eventTypes.length > 1,
            options: eventTypes.map(type => new MultipleChoiceUIFilterOption(type.name, type.id)),
            wrapper: { typeId: { $in: FilterWrapperMarker } },
        }),
        new DateFilterBuilder({ name: $t('%1Of'), icon: 'calendar', key: 'startDate' }),
        new DateFilterBuilder({ name: $t('%1P8'), icon: 'calendar', key: 'endDate' }),
    ],
});
const filter = reactive(createDefaultFilter() as object) as GroupUIFilter;

/** The current period, also for a member who left: the pill shows it, and removing it shows everything. */
function createDefaultFilter() {
    const filter = builder.create() as GroupUIFilter;
    const period = organization.value?.period.period;
    const periodFilter = period ? periodBuilder.fromFilter({ periodId: { $: '$rel', name: period.name, value: period.id } }) : null;
    if (periodFilter) {
        filter.filters = [periodFilter];
    }
    return filter;
}

const compilers = new Map([
    ...baseInMemoryFilterCompilers,
    ...['periodId', 'name', 'typeId', 'startDate', 'endDate'].map(key => [key, createInMemoryFilterCompiler(key)] as const),
]);
const filtered = computed(() => {
    const matches = compileToInMemoryFilter(filter.build(), compilers);
    return (attendances.value ?? []).filter(attendance => matches(attendance));
});
const count = (result: AttendanceResult) => filtered.value.filter(a => a.result === result).length;
const proportions = computed(() => [
    { key: 'present', label: $t('aanwezig'), result: AttendanceResult.Present },
    { key: 'excused', label: $t('verontschuldigd'), result: AttendanceResult.Excused },
    { key: 'absent', label: $t('afwezig'), result: AttendanceResult.Absent },
].map(({ key, label, result }) => ({ key, label, value: count(result), variant: getResultStatus(result).variant })));

function getDescription(attendance: MemberAttendance) {
    // Why someone was missing, or that they had said they would come
    const wouldCome = attendance.result === AttendanceResult.Absent && attendance.answer === AttendanceAnswer.Present ? $t('Zou komen') : null;
    const maybe = attendance.result === AttendanceResult.Absent && attendance.answer === AttendanceAnswer.Maybe ? getAnswerStatus(attendance.answer).label : null;
    const reason = attendance.result === AttendanceResult.Present ? null : attendance.reason;
    return [Formatter.capitalizeFirstLetter(Formatter.dateWithDay(attendance.startDate)), reason ?? wouldCome ?? maybe].filter(text => !!text).join(' · ');
}

const { presentPositionableSheet } = usePositionableSheet();
// The active filters are always visible here, also on a phone, so the button opens the list of filters to add
async function addFilter(event: MouseEvent) {
    await presentPositionableSheet(event, {
        components: [new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('#filters/UIFilterSheetRootView.vue'), { filter, closeWhenApplied: true }),
        })],
    }, { width: filterSheetWidth });
}

async function open(attendance: MemberAttendance) {
    try {
        const { results } = await eventsFetcher.fetch(new LimitedFilteredRequest({ filter: { id: attendance.id }, limit: 1 }));
        if (!results.length) {
            Toast.error($t('%yc')).show();
            return;
        }
        await present({
            components: [new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('#events/EventOverview.vue'), { event: results[0] }),
                // The attendance can be corrected there
                onVnodeUnmounted: () => void load(),
            })],
            modalDisplayStyle: 'popup',
        });
    } catch (error) {
        Toast.fromError(error).show();
    }
}
</script>

<style scoped lang="scss">
.filter {
    display: flex;
    align-items: center;
    min-height: 34px;
    margin: 0 0 12px;
}

.proportions {
    margin-bottom: 20px;
}
</style>
