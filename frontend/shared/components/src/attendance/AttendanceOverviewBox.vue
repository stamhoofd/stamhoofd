<template>
    <div class="container" data-testid="attendance-overview">
        <STSeparator />
        <STTitle :level="2">
            {{ $t('Aanwezigheden') }}
            <template v-if="!attendances.isForbidden && (canInvite || canTake)" #actions>
                <STButton v-if="canInvite && isPhone" variant="icon" icon="email" :label="$t('Uitnodigen')" data-testid="attendance-invite" @click="emit('invite', $event)" />
                <STButton v-else-if="canInvite" variant="text" icon="email" data-testid="attendance-invite" @click="emit('invite', $event)">
                    {{ $t('Uitnodigen') }}
                </STButton>
                <STButton v-if="canTake" variant="text" icon="check-list-filled" data-testid="attendance-take" @click="emit('take')">
                    {{ $t('Opnemen') }}
                </STButton>
            </template>
        </STTitle>
        <STMessageBox v-if="attendances.isForbidden" data-testid="attendance-forbidden">
            {{ $t('Je hebt geen toegang tot de leden van deze activiteit. Vraag die toegang aan een hoofdbeheerder om aanwezigheden te bekijken en op te nemen.') }}
        </STMessageBox>
        <STErrorsDefault :error-box="errors.errorBox" />
        <STDefinitionList v-if="!errors.errorBox && !attendances.isForbidden" :aria-label="$t('Aanwezigheden')">
            <STDefinitionListItem
                :icon="isTaken ? 'success' : 'group'"
                :label="isTaken ? $t('Opgenomen') : $t('Verwacht')"
                :value="attendances.list ? countText : null"
                :placeholder="$t('Laden...')"
                :selectable="!!attendances.list"
                @click="emit('open')"
            >
                <template v-if="attendances.attendees.length" #right>
                    <AttendeePictures :people="attendances.attendees" :max="isPhone ? 3 : 5" />
                </template>
            </STDefinitionListItem>
        </STDefinitionList>
    </div>
</template>

<script setup lang="ts">
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useVisibilityChange } from '#hooks/useVisibilityChange.ts';
import { Request } from '@stamhoofd/common-networking';
import { hasAttendanceAnswers } from '@stamhoofd/structures/attendance/attendanceAnswerPeriod.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { computed, onMounted, watch } from 'vue';
import { getAttendeeCountText, getMemberCountText } from './attendanceStatus.ts';
import AttendeePictures from './AttendeePictures.vue';
import type { EventAttendances } from './useEventAttendances.ts';

const props = defineProps<{
    attendances: EventAttendances;
    canInvite: boolean;
    canTake: boolean;
}>();

const emit = defineEmits<{
    invite: [event: MouseEvent];
    take: [];
    open: [];
}>();

const errors = useErrors();
const isPhone = useIsPhone();
// Most past events have recorded attendance, so the label stays the same while loading
const isTaken = computed(() => props.attendances.list ? props.attendances.isTaken : props.attendances.event.endDate < new Date());
const countText = computed(() => {
    const { isTaken, attendees, attendances, event } = props.attendances;
    // Without answers everyone is expected
    return isTaken || hasAttendanceAnswers(event) ? getAttendeeCountText(attendees.length) : getMemberCountText(attendances.length);
});

async function load() {
    try {
        await props.attendances.load();
        errors.errorBox = null;
    } catch (error) {
        if (Request.isAbortError(error) || props.attendances.isForbidden) {
            return;
        }
        if (!props.attendances.list) {
            errors.errorBox = new ErrorBox(error);
        }
    }
}

onMounted(load);
// Who the event is meant for can change in the settings
watch(() => {
    const { startDate, endDate, group, meta: { groups, defaultAgeGroupIds, minAge, maxAge, allowNonMembers } } = props.attendances.event;
    return JSON.stringify([startDate, endDate, group?.id, groups?.map(g => g.id), defaultAgeGroupIds, minAge, maxAge, allowNonMembers]);
}, load);
useVisibilityChange(() => {
    if (document.visibilityState === 'visible') {
        void load();
    }
});
</script>
