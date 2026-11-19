<template>
    <div class="st-view judicial-record-success-view" data-testid="judicial-record-success-view">
        <main>
            <span class="icon success green" />

            <h1 class="style-title-1" data-testid="judicial-record-success-title">
                {{ title }}
            </h1>

            <p v-if="description" class="style-description-small" data-testid="judicial-record-success-description">
                {{ description }}
            </p>

            <button class="button primary full judicial-record-success-close" type="button" data-testid="judicial-record-close" @click="close">
                <span>{{ $t('Sluiten') }}</span>
                <span class="icon arrow-right" />
            </button>
        </main>
    </div>
</template>

<script setup lang="ts">
import { useDismiss } from '@stamhoofd/browser-navigation';
import { JudicialRecordStatus } from '@stamhoofd/structures';
import { computed } from 'vue';
import type { JudicialRecordSuccessProps } from './JudicialRecordStepProps';

const props = defineProps<JudicialRecordSuccessProps>();

const dismiss = useDismiss();

const memberName = props.member.patchedMember.firstName;

const title = computed(() => {
    if (props.status === JudicialRecordStatus.Ok) {
        return props.onBehalfOfMember
            ? $t('Het uittreksel van {member} is nagekeken en goedgekeurd', { member: memberName })
            : $t('Jouw uittreksel is nagekeken en goedgekeurd');
    }

    return props.onBehalfOfMember
        ? $t('Het uittreksel van {member} is opgeslagen en wordt beoordeeld', { member: memberName })
        : $t('Jouw uittreksel is opgeslagen en wordt beoordeeld');
});

/** Only when the member already carries the status the backend answered with: otherwise it describes another one. */
const description = computed(() => {
    const judicialRecord = props.member.judicialRecord;
    return judicialRecord.status === props.status ? judicialRecord.description : '';
});

async function close() {
    await dismiss({ force: true });
}
</script>

<style lang="scss">
.judicial-record-success-close {
    margin-top: 20px;
}
</style>
