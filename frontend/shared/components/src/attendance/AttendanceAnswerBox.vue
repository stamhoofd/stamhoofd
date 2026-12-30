<template>
    <div v-if="own.length" ref="box" class="container" data-testid="attendance-answer-box">
        <STSeparator />
        <template v-if="own.length === 1 && own[0].isSelf">
            <STStatusPicker
                :model-value="own[0].answer"
                :options="getOwnAnswerOptions({ allowMaybe })"
                :label="$t('Kom je?')"
                :disabled="!canAnswer"
                @update:model-value="answer(own[0], $event)"
                @choose="askQuestions(own[0], $event)"
            />
            <STSecondaryText v-if="own[0].reason" class="below" :label="$t('Reden: {reason}', { reason: own[0].reason })" />
        </template>
        <STList v-else>
            <STListItem v-for="member of own" :key="member.memberId" :data-member-id="member.memberId" left-align="center" data-testid="attendance-answer-row">
                <template #left>
                    <AttendanceThumbnail :person="member" />
                </template>
                <STListItemTitle :title="member.firstName" />
                <STSecondaryText :label="[getAnswerStatus(member.answer).label, member.reason].filter(text => !!text).join(' · ')" />
                <template #right>
                    <STStatusPicker
                        size="small"
                        :model-value="member.answer"
                        :options="getAnswerOptions({ allowMaybe })"
                        :label="$t('Komt {name}?', { name: member.firstName })"
                        :disabled="!canAnswer"
                        @update:model-value="answer(member, $event)"
                        @choose="askQuestions(member, $event)"
                    />
                </template>
            </STListItem>
        </STList>
        <STSecondaryText v-if="!canAnswer" class="below" :label="$t('Je kan niet meer antwoorden.')" />
        <STMessageBox v-if="notRegisteredText" class="below" data-testid="attendance-not-registered">
            {{ notRegisteredText }}
        </STMessageBox>
    </div>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useUser } from '#hooks/useUser.ts';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import type { PlatformFamily } from '@stamhoofd/structures';
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendeesVisibility } from '@stamhoofd/structures/attendance/Attendance.js';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STStatusPicker from '@stamhoofd/ui/inputs/STStatusPicker.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, useTemplateRef } from 'vue';
import { askAttendanceReason } from './askAttendanceReason.ts';
import { getAnswerOptions, getAnswerStatus, getOwnAnswerOptions } from './attendanceStatus.ts';
import AttendanceThumbnail from './AttendanceThumbnail.vue';
import type { MemberEventAttendanceManager } from './useMemberEventAttendance.ts';

/** Where the members of the current user say if they come. */
const props = defineProps<{
    attendance: MemberEventAttendanceManager;
    /** The members of the current user */
    family: PlatformFamily;
    /** Whether the view has a button to register. */
    canRegister: boolean;
}>();

const { presentPositionableSheet } = usePositionableSheet();
const user = useUser();
const box = useTemplateRef<HTMLElement>('box');
const own = computed(() => props.attendance.data?.own ?? []);
const canAnswer = computed(() => props.attendance.data?.canAnswer ?? false);
const allowMaybe = computed(() => props.attendance.data?.allowMaybe ?? true);

const notRegisteredText = computed(() => {
    const members = own.value.filter(a => a.needsRegistration && a.answer === AttendanceAnswer.Present);
    if (!members.length || !props.canRegister) {
        return null;
    }
    if (members[0].isSelf) {
        return $t('Je bent nog niet ingeschreven. Dat doe je apart, met de knop Inschrijven.');
    }
    const names = Formatter.joinLast(members.map(m => m.firstName), ', ', ' ' + $t('en') + ' ');
    return members.length === 1
        ? $t('{names} is nog niet ingeschreven. Dat doe je apart, met de knop Inschrijven.', { names })
        : $t('{names} zijn nog niet ingeschreven. Dat doe je apart, met de knop Inschrijven.', { names });
});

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
    if (user.value?.impersonatedBy) {
        // An administrator who looks at the account can't choose for the member
        return;
    }
    const platformMember = props.family.members.find(m => m.id === memberId);
    if (!platformMember) {
        return;
    }
    const anchor = box.value?.querySelector(`[data-member-id="${memberId}"]`) ?? box.value;
    presentPositionableSheet({ currentTarget: anchor } as unknown as MouseEvent, {
        components: [AsyncComponent(() => import('./AttendanceVisibilityView.vue'), {
            member: platformMember,
            attendance: member,
            canChangePicture: data.canChangePictures,
            onSaved: async () => await props.attendance.reload(),
        })],
    }, { width: 440, padding: 4, minimumHeight: 460 }).catch(console.error);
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
