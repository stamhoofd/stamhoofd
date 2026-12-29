<template>
    <STView :title="$t('Aanwezigheden')" data-testid="who-is-coming-view">
        <div v-for="group of groups" :key="group.answer" class="group">
            <STTableGroupHeader
                :expanded="!collapsed.includes(group.answer)"
                :label="group.status.label"
                :count="group.attendees.length + group.anonymousCount"
                :icon="group.status.icon"
                :variant="group.status.variant === 'gray' ? undefined : group.status.variant"
                @update:expanded="toggle(group.answer)"
            />
            <STList v-if="!collapsed.includes(group.answer)">
                <STListItem v-for="(attendee, index) of group.attendees" :key="index" left-align="center">
                    <template #left>
                        <AttendanceThumbnail :person="attendee" />
                    </template>
                    <STListItemTitle :title="attendee.name" />
                    <STSecondaryText v-if="attendee.groups.length" :label="Formatter.joinLast(attendee.groups, ', ', ' ' + $t('en') + ' ')" />
                </STListItem>
                <STListItem v-if="group.anonymousCount" left-align="center" data-testid="anonymous-attendees">
                    <template #left>
                        <STThumbnail icon="user" variant="gray" radius="circle" size="large" />
                    </template>
                    <STSecondaryText :label="group.anonymousCount === 1 ? $t('1 anoniem lid') : $t('{count} anonieme leden', { count: group.anonymousCount.toString() })" />
                </STListItem>
            </STList>
        </div>
    </STView>
</template>

<script setup lang="ts">
import type { EventAttendee } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer } from '@stamhoofd/structures/attendance/Attendance.js';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STTableGroupHeader from '@stamhoofd/ui/layout/STTableGroupHeader.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import { getAnswerStatus } from './attendanceStatus.ts';
import AttendanceThumbnail from './AttendanceThumbnail.vue';

const props = defineProps<{
    attendees: EventAttendee[];
    /** The answers of members who don't want to be seen. */
    anonymousAnswers: AttendanceAnswer[];
}>();

const collapsed = ref<AttendanceAnswer[]>([]);
const groups = computed(() => [AttendanceAnswer.Present, AttendanceAnswer.Maybe, AttendanceAnswer.Absent]
    .map(answer => ({
        answer,
        status: getAnswerStatus(answer),
        attendees: props.attendees.filter(a => a.answer === answer),
        anonymousCount: props.anonymousAnswers.filter(a => a === answer).length,
    }))
    .filter(group => group.attendees.length + group.anonymousCount));

function toggle(answer: AttendanceAnswer) {
    collapsed.value = collapsed.value.includes(answer) ? collapsed.value.filter(a => a !== answer) : [...collapsed.value, answer];
}
</script>

<style scoped lang="scss">
.group + .group {
    margin-top: 20px;
}
</style>
