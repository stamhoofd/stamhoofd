<template>
    <STView :title="title" data-testid="member-attendances-view">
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
                <STProportionBar class="proportions" v-bind="getAttendanceProportions(filtered)" />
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
        <div v-if="visibility" class="visibility" data-testid="member-visibility">
            <STSecondaryText :label="visibility" />
            <STButton v-if="canHide" variant="text" size="small" :loading="hiding" data-testid="hide-member" @click="hide">
                {{ $t('Maak anoniem') }}
            </STButton>
        </div>
    </STView>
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
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { usePatchMemberDetails } from '#members/hooks/usePatchMemberDetails.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { PlatformMember } from '@stamhoofd/structures';
import { baseInMemoryFilterCompilers, BooleanStatus, compileToInMemoryFilter, createInMemoryFilterCompiler, FilterWrapperMarker, LimitedFilteredRequest, MemberDetails } from '@stamhoofd/structures';
import type { MemberAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { getEventTypes } from '@stamhoofd/structures/helpers/getEventTypes.js';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STFilterButton from '@stamhoofd/ui/actions/STFilterButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STProportionBar from '@stamhoofd/ui/feedback/STProportionBar.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STStatusIcon from '@stamhoofd/ui/typography/STStatusIcon.vue';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onMounted, reactive, ref } from 'vue';
import { getAnswerStatus, getResultStatus } from './attendanceStatus.ts';
import { getAttendanceProportions } from './getAttendanceProportions.ts';
import { useMemberAttendances } from './useMemberAttendances.ts';

const props = defineProps<{
    member: PlatformMember;
}>();

const organization = useOrganization();
const platform = usePlatform();
const auth = useAuth();
const patchDetails = usePatchMemberDetails();
const errors = useErrors();
const present = usePresent();
const eventsFetcher = useEventsObjectFetcher();
const { load: loadAttendances } = useMemberAttendances();
const attendances = ref(null) as Ref<MemberAttendance[] | null>;
const title = computed(() => $t('Aanwezigheden van {name}', { name: props.member.patchedMember.details.firstName }));

/** Who sees the member at activities. Null until the member or a parent was asked. */
const visibility = computed(() => {
    const { showInAttendances, publicName: name, profilePicture, pictureConsent } = props.member.patchedMember.details;
    if (!showInAttendances) {
        return null;
    }
    if (!showInAttendances.value) {
        return $t('{name} is anoniem voor andere leden. Enkel het lid of de ouders kunnen dit wijzigen.', { name });
    }
    return profilePicture && !pictureConsent
        ? $t('Andere leden zien of {name} naar activiteiten komt, zonder profielfoto.', { name })
        : $t('Andere leden zien of {name} naar activiteiten komt.', { name });
});
const canHide = computed(() => !!props.member.patchedMember.details.showInAttendances?.value && auth.canAccessPlatformMember(props.member, PermissionLevel.Write));
const hiding = ref(false);

async function hide() {
    const { publicName: name } = props.member.patchedMember.details;
    if (hiding.value || !await CenteredMessage.confirm({
        title: $t('{name} anoniem maken?', { name }),
        description: $t('Andere leden zien dan enkel nog een anoniem lid. Enkel het lid of de ouders kunnen dit terugdraaien.'),
        confirmText: $t('Maak anoniem'),
    })) {
        return;
    }
    hiding.value = true;
    try {
        await patchDetails(props.member, MemberDetails.patch({ showInAttendances: BooleanStatus.create({ value: false }) }));
    } catch (error) {
        Toast.fromError(error).show();
    }
    hiding.value = false;
}

onMounted(load);

async function load() {
    errors.errorBox = null;
    try {
        const loaded = await loadAttendances(props.member);
        if (loaded.length && !loaded.some(a => a.periodId === organization.value?.period.period.id)) {
            // Nothing yet in the current period, so show what there is
            filter.filters = [];
        }
        attendances.value = loaded;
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

.visibility {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin-top: 20px;
}

.proportions {
    margin-bottom: 20px;
}
</style>
