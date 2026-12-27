<template>
    <div v-if="own.length" class="container" data-testid="attendance-answer-box">
        <STSeparator />
        <template v-if="own.length === 1">
            <STStatusPicker
                :model-value="own[0].answer"
                :options="getOwnAnswerOptions({ allowMaybe })"
                :label="$t('Kom je?')"
                :disabled="!canAnswer"
                @update:model-value="answer(own[0], $event)"
                @choose="askReason(own[0], $event)"
            />
            <STSecondaryText v-if="own[0].reason" class="below" :label="$t('Reden: {reason}', { reason: own[0].reason })" />
        </template>
        <STList v-else>
            <STListItem v-for="member of own" :key="member.memberId" left-align="center" data-testid="attendance-answer-row">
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
                        @choose="askReason(member, $event)"
                    />
                </template>
            </STListItem>
        </STList>
        <STMessageBox v-if="notRegisteredText" class="below" data-testid="attendance-not-registered">
            {{ notRegisteredText }}
        </STMessageBox>
    </div>
</template>

<script setup lang="ts">
import type { OwnAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer } from '@stamhoofd/structures/attendance/Attendance.js';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STStatusPicker from '@stamhoofd/ui/inputs/STStatusPicker.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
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
    /** Whether the view has a button to register. */
    canRegister: boolean;
}>();

const own = computed(() => props.attendance.data?.own ?? []);
const canAnswer = computed(() => props.attendance.data?.canAnswer ?? false);
const allowMaybe = computed(() => props.attendance.data?.allowMaybe ?? true);

const notRegisteredText = computed(() => {
    const members = own.value.filter(a => a.needsRegistration && a.answer === AttendanceAnswer.Present);
    if (!members.length || !props.canRegister) {
        return null;
    }
    if (own.value.length === 1) {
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

function askReason(member: OwnAttendance, answer: AttendanceAnswer) {
    if (answer === AttendanceAnswer.Present) {
        return;
    }
    askAttendanceReason({ ...member, answer } as OwnAttendance, {
        hasFamily: own.value.length > 1,
        save: async (reason) => {
            // Saving the answer replaced the list in the meantime
            const current = own.value.find(a => a.memberId === member.memberId);
            if (current) {
                await props.attendance.setReason(current, reason);
            }
        },
    });
}
</script>

<style scoped lang="scss">
.below {
    margin-top: 12px;
}
</style>
