<template>
    <!-- Recording attendance replaces the columns -->
    <AttendanceTableView :key="attendances.isTaken ? 'results' : 'answers'" v-bind="props" />
</template>

<script setup lang="ts">
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import AttendanceTableView from './AttendanceTableView.vue';
import type { EventAttendances } from './useEventAttendances.ts';

/** The table with everyone an event is meant for: their answers, and the results once attendance is recorded. */
const props = defineProps<{
    attendances: EventAttendances;
    allowMaybe: boolean;
    canWrite: boolean;
    /** Opens an email to these members. Not set if the administrator can't send emails. */
    onEmail?: (attendances: EventAttendance[]) => Promise<void>;
}>();
</script>
