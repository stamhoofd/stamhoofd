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

            <p v-if="status === JudicialRecordStatus.UnderReview && !onBehalfOfMember" class="style-description-small" data-testid="judicial-record-success-next">
                {{ $t('Je krijgt een e-mail als er iets niet in orde is. Je kan de status altijd bekijken bij je gegevens.') }}
            </p>

            <button class="button primary full judicial-record-success-close" type="button" data-testid="judicial-record-close" @click="close">
                <span>{{ $t('%9b') }}</span>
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
            ? $t('%aCY', { member: memberName })
            : $t('%aEY');
    }

    return props.onBehalfOfMember
        ? $t('%aDT', { member: memberName })
        : $t('%aEF');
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
