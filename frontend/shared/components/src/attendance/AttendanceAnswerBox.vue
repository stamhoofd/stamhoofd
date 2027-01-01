<template>
    <div v-if="attendance.errorBox" class="container">
        <STSeparator />
        <STErrorsDefault :error-box="attendance.errorBox" />
        <STButton variant="text" icon="retry" @click="attendance.retry()">
            {{ $t('%1EU') }}
        </STButton>
    </div>
    <div v-else-if="own.length" class="container" data-testid="attendance-answer-box">
        <STSeparator />
        <template v-if="own.length === 1 && own[0].isSelf">
            <STStatusPicker
                :model-value="own[0].answer"
                :options="getOwnAnswerOptions({ allowMaybe })"
                :label="$t('Kom je?')"
                :disabled="isDisabled"
                @update:model-value="answer(own[0], $event)"
                @choose="askQuestions(own[0], $event)"
            />
            <STSecondaryText v-if="own[0].reason" class="below" :label="$t('Reden: {reason}', { reason: own[0].reason })" />
        </template>
        <STList v-else>
            <STListItem v-for="member of own" :key="member.memberId" left-align="center" data-testid="attendance-answer-row">
                <template #left>
                    <AttendanceThumbnail :person="member" />
                </template>
                <STListItemTitle :title="member.firstName" />
                <STSecondaryText v-if="getDescription(member)" :label="getDescription(member)" />
                <template #right>
                    <STStatusPicker
                        size="small"
                        :labels="labels"
                        :model-value="member.answer"
                        :options="getAnswerOptions({ allowMaybe })"
                        :label="member.isSelf ? $t('Kom je?') : $t('Komt {name}?', { name: member.firstName })"
                        :disabled="isDisabled"
                        @update:model-value="answer(member, $event)"
                        @choose="askQuestions(member, $event)"
                    />
                </template>
            </STListItem>
        </STList>
        <STSecondaryText v-if="periodText" class="below" :label="periodText" data-testid="attendance-answer-period" />
        <STMessageBox v-if="notRegisteredText" class="below" data-testid="attendance-not-registered">
            {{ notRegisteredText }}
        </STMessageBox>
        <STButton v-if="membersWithChoice.length" class="below" variant="text" size="small" icon="eye" data-testid="attendance-visibility-button" @click="editVisibility">
            {{ $t('Wat andere leden zien') }}
        </STButton>
    </div>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { usePresentLoaded } from '#containers/usePresentLoaded.ts';
import { useDeviceWidth } from '#hooks/useDeviceWidth.ts';
import { useUser } from '#hooks/useUser.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import type { Event, PlatformFamily } from '@stamhoofd/structures';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendeesVisibility } from '@stamhoofd/structures/attendance/Attendance.js';
import { getAttendanceDeadline } from '@stamhoofd/structures/attendance/attendanceAnswerPeriod.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STStatusPicker from '@stamhoofd/ui/inputs/STStatusPicker.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import { bottomSheetMaxWidth } from '@stamhoofd/ui/overlays/usePositionableSheet.ts';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { askAttendanceReason } from './askAttendanceReason.ts';
import { getAnswerOptions, getAnswerStatus, getOwnAnswerOptions } from './attendanceStatus.ts';
import AttendanceThumbnail from './AttendanceThumbnail.vue';
import type { MemberEventAttendanceManager } from './useMemberEventAttendance.ts';

/** Where the members of the current user say if they come. */
const props = defineProps<{
    attendance: MemberEventAttendanceManager;
    event: Event;
    /** The members of the current user */
    family: PlatformFamily;
    /** Whether the view has a button to register. */
    canRegister: boolean;
}>();

const present = usePresentLoaded();
const user = useUser();
const deviceWidth = useDeviceWidth();
const labels = computed(() => {
    if (deviceWidth.value > bottomSheetMaxWidth) {
        return 'all';
    }
    // On small phones a text next to the icon leaves no room for the name
    return deviceWidth.value >= 370 ? 'selected' : 'none';
});
const own = computed(() => props.attendance.data?.own ?? []);
const canAnswer = computed(() => props.attendance.data?.canAnswer ?? false);
// An administrator who looks at the account can't answer for the member
const isDisabled = computed(() => !canAnswer.value || !!user.value?.impersonatedBy);

const periodText = computed(() => {
    if (!canAnswer.value) {
        return $t('Je kan niet meer antwoorden.');
    }
    // Until the start needs no explanation
    return props.event.meta.attendanceDaysBefore === 0
        ? null
        : $t('Je kan antwoorden tot {date}.', { date: Formatter.dateTimeWithDay(getAttendanceDeadline(props.event)) });
});
const allowMaybe = computed(() => props.attendance.data?.allowMaybe ?? true);

const notRegisteredText = computed(() => {
    const members = own.value.filter(a => a.needsRegistration && a.answer === AttendanceAnswer.Present);
    if (!members.length || !props.canRegister) {
        return null;
    }
    if (members.length === 1 && members[0].isSelf) {
        return $t('Je bent nog niet ingeschreven. Dat doe je apart, met de knop Inschrijven.');
    }
    const names = Formatter.joinLast(members.map(m => m.firstName), ', ', ' ' + $t('en') + ' ');
    return members.length === 1
        ? $t('{names} is nog niet ingeschreven. Dat doe je apart, met de knop Inschrijven.', { names })
        : $t('{names} zijn nog niet ingeschreven. Dat doe je apart, met de knop Inschrijven.', { names });
});

function getDescription(member: OwnAttendance) {
    return [labels.value === 'none' ? getAnswerStatus(member.answer).label : null, member.reason].filter(text => !!text).join(' · ');
}

function answer(member: OwnAttendance, answer: AttendanceAnswer | null) {
    if (answer) {
        void props.attendance.answer(member, answer);
    }
}

/** Whether other members can see this member, once per member and per picture. Not when nobody sees who is coming. */
function askVisibility(memberId: string) {
    const member = own.value.find(a => a.memberId === memberId);
    const data = props.attendance.data;
    if (!member || !data || data.visibility === AttendeesVisibility.Hidden) {
        return;
    }
    if (member.showInAttendances !== null && !member.needsPictureConsent) {
        return;
    }
    openVisibility(member, { isEditing: false });
}

function openVisibility(member: OwnAttendance, { isEditing }: { isEditing: boolean }) {
    const data = props.attendance.data;
    if (!data || user.value?.impersonatedBy) {
        // An administrator who looks at the account can't choose for the member
        return;
    }
    const platformMember = props.family.members.find(m => m.id === member.memberId);
    if (!platformMember) {
        return;
    }
    present({
        components: [AsyncComponent(() => import('./AttendanceVisibilityView.vue'), {
            member: platformMember,
            attendance: member,
            canChangePicture: data.canChangePictures,
            isEditing,
            onSaved: async (isVisible: boolean) => await props.attendance.setVisibility(member.memberId, isVisible),
        })],
        modalDisplayStyle: document.documentElement.clientWidth <= bottomSheetMaxWidth ? 'bottom-sheet' : 'sheet',
    }).catch(console.error);
}

/** Who can choose here: also who closed the question, or never got it because they answered with the arrow keys. */
const membersWithChoice = computed(() => user.value?.impersonatedBy
    ? []
    : own.value.filter(member => member.showInAttendances !== null || (member.answer !== null && props.attendance.data?.visibility !== AttendeesVisibility.Hidden)));

async function editVisibility(event: MouseEvent) {
    if (membersWithChoice.value.length === 1) {
        openVisibility(membersWithChoice.value[0], { isEditing: true });
        return;
    }
    await new ContextMenu([membersWithChoice.value.map(member => new ContextMenuItem({
        name: member.firstName,
        description: member.showInAttendances ? $t('Zichtbaar') : $t('Anoniem'),
        action: () => openVisibility(member, { isEditing: true }),
    }))]).show({ button: event.currentTarget as HTMLElement, yOffset: 5 });
}

function askQuestions(member: OwnAttendance, answer: AttendanceAnswer) {
    if (answer === AttendanceAnswer.Present) {
        askVisibility(member.memberId);
        return;
    }
    askAttendanceReason({ ...member, answer } as OwnAttendance, {
        save: async reason => await props.attendance.setReason(member.memberId, answer, reason),
        skip: async () => {
            // Saving the answer failed while the message was open, so it shows the previous answer again
            const current = own.value.find(a => a.memberId === member.memberId);
            if (current && current.answer !== answer) {
                await props.attendance.answer(current, answer);
            }
        },
        onClosed: () => askVisibility(member.memberId),
    });
}
</script>

<style scoped lang="scss">
.below {
    margin-top: 12px;
}
</style>
