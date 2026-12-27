<template>
    <div v-if="!isHidden" class="container" data-testid="attendance-overview">
        <STSeparator />
        <STTitle :level="2">
            {{ $t('Aanwezigheden') }}
            <template v-if="canInvite || canTake" #actions>
                <STButton v-if="canInvite && isPhone" variant="icon" icon="email" :label="$t('Uitnodigen')" data-testid="attendance-invite" @click="emit('invite', $event)" />
                <STButton v-else-if="canInvite" variant="text" icon="email" data-testid="attendance-invite" @click="emit('invite', $event)">
                    {{ $t('Uitnodigen') }}
                </STButton>
                <STButton v-if="canTake" variant="text" icon="check-list" data-testid="attendance-take" @click="emit('take')">
                    {{ $t('Opnemen') }}
                </STButton>
            </template>
        </STTitle>
        <STErrorsDefault :error-box="errors.errorBox" />
        <STDefinitionList v-if="!errors.errorBox" :aria-label="$t('Aanwezigheden')">
            <STDefinitionListItem
                :icon="attendances.isTaken ? 'success' : 'group'"
                :label="attendances.isTaken ? $t('Opgenomen') : $t('Verwacht')"
                :value="attendances.list ? getAttendeeCountText(attendances.attendees.length) : null"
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
import { useRequestOwner } from '#hooks/networking/useRequestOwner.ts';
import { useVisibilityChange } from '#hooks/useVisibilityChange.ts';
import { isSimpleError, isSimpleErrors } from '@stamhoofd/common-errors';
import { Request } from '@stamhoofd/common-networking';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { useIsPhone } from '@stamhoofd/web-environment/WebEnvironment';
import { onMounted, ref } from 'vue';
import { getAttendeeCountText } from './attendanceStatus.ts';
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
const owner = useRequestOwner();
const isPhone = useIsPhone();
const isHidden = ref(false);

async function load() {
    try {
        await props.attendances.load({ owner });
        errors.errorBox = null;
    } catch (error) {
        if (Request.isAbortError(error)) {
            return;
        }
        // Someone who can open the event, but none of its members
        if ((isSimpleError(error) || isSimpleErrors(error)) && error.hasCode('permission_denied')) {
            isHidden.value = true;
            return;
        }
        if (!props.attendances.list) {
            errors.errorBox = new ErrorBox(error);
        }
    }
}

onMounted(load);
useVisibilityChange(() => {
    if (document.visibilityState === 'visible') {
        void load();
    }
});
</script>
