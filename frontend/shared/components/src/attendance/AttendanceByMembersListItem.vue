<template>
    <STCheckboxListItem v-model="model" :title="$t('Leden kunnen vooraf laten weten of ze komen')" :description="description" data-testid="attendance-by-members">
        <STInputBox v-slot="{ id }" :title="$t('Antwoorden kan tot')">
            <STDropdown :id="id" v-model="deadline" width="full" data-testid="attendance-deadline">
                <option value="days">
                    {{ $t('Een aantal dagen voor de start') }}
                </option>
                <option value="start">
                    {{ $t('De start van de activiteit') }}
                </option>
                <option value="end">
                    {{ $t('Het einde van de activiteit') }}
                </option>
            </STDropdown>
        </STInputBox>
        <STInputBox v-if="deadline === 'days'" v-slot="{ id }" :title="$t('Aantal dagen voor de start')" error-fields="meta.attendanceDaysBefore">
            <STNumberInput
                :id="id"
                v-model="daysBefore"
                :suffix="daysBefore === 1 ? $t('dag') : $t('dagen')"
                :min="1"
                :max="maxAttendanceDaysBefore"
                :fraction-digits="0"
                data-testid="attendance-days-before"
            />
        </STInputBox>
    </STCheckboxListItem>
</template>

<script setup lang="ts">
import STInputBox from '#inputs/STInputBox.vue';
import { maxAttendanceDaysBefore } from '@stamhoofd/structures/attendance/attendanceAnswerPeriod.js';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STNumberInput from '@stamhoofd/ui/inputs/STNumberInput.vue';
import { computed } from 'vue';

/** Whether members can answer before an activity, and until when. Used for one activity and for the defaults of a type. */
defineProps<{
    description?: string;
}>();

const model = defineModel<boolean>({ required: true });
/** 0 is until the start, null until the end */
const daysBefore = defineModel<number | null>('daysBefore', { required: true });

const deadline = computed<'days' | 'start' | 'end'>({
    get: () => {
        if (daysBefore.value === null) {
            return 'end';
        }
        return daysBefore.value === 0 ? 'start' : 'days';
    },
    set: (deadline) => {
        daysBefore.value = { days: 1, start: 0, end: null }[deadline];
    },
});
</script>
