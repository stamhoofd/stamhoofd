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
import { Request } from '@stamhoofd/common-networking';
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceChange, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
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
import { createResultChange } from './useEventAttendances.ts';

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
const originalAnswer = props.attendance.answer;
const originalResult = props.attendance.result;
const answer = ref(originalAnswer);
const result = ref(originalResult);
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
        // Only what changed: someone else can record the same person in the meantime
        const change = isTaken && result.value !== originalResult
            ? createResultChange(props.attendance, result.value)
            : AttendanceChange.create({ memberId: props.attendance.id });
        if (!isTaken && answer.value !== originalAnswer) {
            change.answer = answer.value;
        }
        if (hasReason.value && reason.value !== originalReason) {
            // Members only see a reason that they wrote themselves
            change.reason = reason.value;
        }
        await props.attendances.change([change], { owner });
        props.onSaved?.();
        await pop({ force: true });
    } catch (error) {
        errors.errorBox = new ErrorBox(error);
        if (Request.isNetworkError(error)) {
            // The server can have saved it, without us getting the response
            props.onSaved?.();
        }
    }
    saving.value = false;
}

defineExpose({
    // Closing cancels the request, and then nobody knows whether it was saved
    shouldNavigateAway: async () => !saving.value && (getValues() === original || await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    })),
});
</script>

<style scoped lang="scss">
.save {
    margin-top: 14px;
}
</style>
