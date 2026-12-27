<template>
    <div class="st-view" :style="bottomSheetStyle" data-testid="edit-attendance-view">
        <STNavigationBar v-if="bottomSheet" :title="isTaken ? $t('Aanwezigheid aanpassen') : $t('Antwoord aanpassen')" disable-dismiss />
        <main>
            <STTitle :level="2" size="large">
                {{ isTaken ? $t('Aanwezigheid van {name}', { name: attendance.firstName }) : $t('Antwoord van {name}', { name: attendance.firstName }) }}
            </STTitle>
            <STErrorsDefault :error-box="errors.errorBox" />
            <STStatusPicker v-if="isTaken" v-model="result" :options="getResultOptions()" :label="$t('Aanwezigheid')" />
            <STStatusPicker v-else v-model="answer" :options="getAnswerOptions({ allowMaybe })" :label="$t('Antwoord')" />
            <STInputBox v-if="hasReason" v-slot="{ id }" width="full" :label="$t('Reden (optioneel)')">
                <STTextarea :id="id" v-model="reason" size="small" :placeholder="$t('Bijvoorbeeld: ziek')" />
            </STInputBox>
            <STButton class="save" variant="primary" width="full" :loading="saving" :disabled="!hasChoice" data-testid="save-attendance" @click="save">
                {{ $t('Opslaan') }}
            </STButton>
        </main>
    </div>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { usePop } from '@stamhoofd/browser-navigation';
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceChange, AttendanceResult, getAttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import STStatusPicker from '@stamhoofd/ui/inputs/STStatusPicker.vue';
import STTextarea from '@stamhoofd/ui/inputs/STTextarea.vue';
import STNavigationBar from '@stamhoofd/ui/navigation/STNavigationBar.vue';
import { useBottomSheet, useBottomSheetViewStyle } from '@stamhoofd/ui/overlays/useBottomSheet.ts';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';
import { getAnswerOptions, getResultOptions } from './attendanceStatus.ts';
import type { EventAttendances } from './useEventAttendances.ts';

const props = defineProps<{
    attendances: EventAttendances;
    attendance: EventAttendance;
    allowMaybe: boolean;
    onSaved?: () => void;
}>();

const pop = usePop();
const errors = useErrors();
const owner = useRequestOwner();
const bottomSheetStyle = useBottomSheetViewStyle();
const bottomSheet = useBottomSheet();

// What this sheet edits stays the same while it is open, also when someone else starts recording
const isTaken = props.attendances.isTaken;
const answer = ref(props.attendance.answer);
const result = ref<AttendanceResult | null>(getAttendanceResult(props.attendance));
const originalReason = props.attendance.reason ?? '';
const reason = ref(originalReason);
const saving = ref(false);
const getValues = () => JSON.stringify([answer.value, result.value, reason.value]);
const original = getValues();

const hasChoice = computed(() => isTaken || !!answer.value);
const hasReason = computed(() => isTaken ? result.value !== AttendanceResult.Present : !!answer.value && answer.value !== AttendanceAnswer.Present);

async function save() {
    if (saving.value || !hasChoice.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;
    try {
        await props.attendances.change([AttendanceChange.create({
            memberId: props.attendance.id,
            ...(isTaken ? { result: result.value } : { answer: answer.value }),
            // Not sent when it is the same: members only see a reason that they wrote themselves
            ...(hasReason.value && reason.value !== originalReason ? { reason: reason.value } : {}),
        })], { owner });
        props.onSaved?.();
        await pop({ force: true });
    } catch (error) {
        errors.errorBox = new ErrorBox(error);
    }
    saving.value = false;
}

defineExpose({
    shouldNavigateAway: async () => getValues() === original || await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    }),
});
</script>

<style scoped lang="scss">
.save {
    margin-top: 14px;
}
</style>
