<template>
    <STDefinitionListItem v-if="isNotTrusted" icon="check-list-filled" :label="$t('Aanwezigheden')" :value="$t('Nog niet zichtbaar')" :description="notTrustedText" />
    <STDefinitionListItem v-else-if="isVisible" icon="check-list-filled" :label="$t('Aanwezigheden')" :selectable="attendance.attendees.length + attendance.anonymousAnswers.length > 0" data-testid="who-is-coming" @click="open">
        <span class="count"><AttendeePictures :people="coming" :max="4" /><span>{{ isExpecting ? getAttendeeCountText(count) : getExpectedCountText(count) }}</span></span>
    </STDefinitionListItem>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useShow } from '@stamhoofd/browser-navigation';
import type { Event } from '@stamhoofd/structures';
import type { MemberEventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendeesVisibility } from '@stamhoofd/structures/attendance/Attendance.js';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { computed } from 'vue';
import { getAttendeeCountText, getExpectedCountText } from './attendanceStatus.ts';
import AttendeePictures from './AttendeePictures.vue';

const props = defineProps<{
    attendance: MemberEventAttendance;
    event: Event;
}>();

const show = useShow();
/** During an event the answers are about who would come, unless members can still answer. */
const isExpecting = computed(() => props.event.startDate > new Date() || props.attendance.canAnswer);
const isVisible = computed(() => props.attendance.own.length > 0 && props.attendance.visibility === AttendeesVisibility.Visible);
const isNotTrusted = computed(() => props.attendance.own.length > 0 && props.attendance.visibility === AttendeesVisibility.NotTrusted);
const notTrustedText = computed(() => {
    const { own } = props.attendance;
    if (own.length > 1) {
        return $t('Je ziet dit zodra je vereniging de nieuwe leden bevestigt. De inschrijvingen zijn wel in orde.');
    }
    return own[0].isSelf
        ? $t('Je ziet dit zodra je vereniging je als nieuw lid bevestigt. Je inschrijving is wel in orde.')
        : $t('Je ziet dit zodra je vereniging {name} als nieuw lid bevestigt. De inschrijving is wel in orde.', { name: own[0].firstName });
});
// The view behind it also has who may come and who does not
const coming = computed(() => props.attendance.attendees.filter(a => a.answer === AttendanceAnswer.Present));
// Members who are anonymous are only counted
const count = computed(() => coming.value.length + props.attendance.anonymousAnswers.filter(answer => answer === AttendanceAnswer.Present).length);

async function open() {
    await show({ components: [AsyncComponent(() => import('./WhoIsComingView.vue'), { attendees: props.attendance.attendees, anonymousAnswers: props.attendance.anonymousAnswers })] });
}
</script>

<style scoped lang="scss">
.count {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
}
</style>
