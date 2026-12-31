<template>
    <div class="container">
        <STInputBox class="max">
            <STList>
                <CheckboxListItem v-model="isDeFactoAssociation" :label="$t('%1CH')" :description="$t('%gI')" />
            </STList>
        </STInputBox>

        <div class="split-inputs">
            <RecordAnswerInput v-if="nameRecord" :record="nameRecord" :answers="answers" :validator="validator" :mark-reviewed="true" @patch="emit('patch', $event)" />
            <RecordAnswerInput v-if="companyNumberRecord" :key="companyNumberRecord.name.toString()" :record="companyNumberRecord" :answers="answers" :validator="validator" :mark-reviewed="true" @patch="emit('patch', $event)" />
        </div>

        <RecordAnswerInput v-if="addressRecord" :record="addressRecord" :answers="answers" :validator="validator" :mark-reviewed="true" @patch="emit('patch', $event)" />
    </div>
</template>

<script lang="ts" setup>
import { PatchMap } from '@stamhoofd/common-encoding';
import type { Validator } from '@stamhoofd/components/errors/Validator.ts';
import CheckboxListItem from '@stamhoofd/components/inputs/CheckboxListItem.vue';
import RecordAnswerInput from '@stamhoofd/components/inputs/RecordAnswerInput.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import type { PatchAnswers, RecordAnswer, RecordSettings } from '@stamhoofd/structures';
import { FiscalOrganiser, FiscalOrganiserField, RecordCheckboxAnswer, RecordTextAnswer } from '@stamhoofd/structures';
import { computed, watch } from 'vue';

const props = defineProps<{
    /**
     * The name, de facto association, company number and address fields of the template definition. The company
     * number is only asked when it is required, see getFiscalCompanyNumberRecord.
     */
    records: RecordSettings[];
    answers: Map<string, RecordAnswer>;
    validator: Validator;
    /**
     * The certificates that were published carry the company number, so the backend refuses to change it or whether
     * it is a reference number. Nothing is then changed automatically: an administrator who changes it gets that error.
     */
    companyNumberLocked: boolean;
}>();

const emit = defineEmits<{
    patch: [patch: PatchAnswers];
}>();

function getRecord(id: string) {
    return props.records.find(r => r.id === id) ?? null;
}

const nameRecord = computed(() => getRecord(FiscalOrganiserField.CompanyName));
const addressRecord = computed(() => getRecord(FiscalOrganiserField.CompanyAddress));
const companyNumberRecord = computed(() => {
    const record = getRecord(FiscalOrganiserField.CompanyNumber);
    return record?.required ? record : null;
});

const companyNumber = computed(() => FiscalOrganiser.getCompanyNumber(props.answers));

/**
 * A reference number and a company number are different numbers: the number of the other kind is kept aside, so it
 * comes back when the checkbox is switched back
 */
const otherNumbers = new Map<boolean, string | null>();

const isDeFactoAssociation = computed({
    get: () => FiscalOrganiser.isDeFactoAssociation(props.answers),
    set: (selected: boolean) => {
        if (selected === isDeFactoAssociation.value) {
            return;
        }
        otherNumbers.set(!selected, companyNumber.value);

        const patch = new PatchMap() as PatchAnswers;
        setDeFactoAssociation(patch, selected);
        setCompanyNumber(patch, otherNumbers.get(selected) ?? null);
        emit('patch', patch);
    },
});

function setDeFactoAssociation(patch: PatchAnswers, selected: boolean) {
    const record = getRecord(FiscalOrganiserField.DeFactoAssociation);
    if (record) {
        patch.set(record.id, RecordCheckboxAnswer.create({ settings: record, selected }));
    }
}

/**
 * A removed number is stored as an empty answer: a certificate that was already built only loses its copy of the
 * number when an answer replaces it
 */
function setCompanyNumber(patch: PatchAnswers, value: string | null) {
    const record = getRecord(FiscalOrganiserField.CompanyNumber);
    if (record) {
        patch.set(record.id, RecordTextAnswer.create({ settings: record, value }));
    }
}

// Templates from before the checkbox only have a company number. The checkbox is stored, so emptying the company
// number does not turn the organiser into a de facto association. Their definition only gets the checkbox after the
// editor is mounted.
watch(() => getRecord(FiscalOrganiserField.DeFactoAssociation) !== null, (hasRecord) => {
    if (!hasRecord || props.companyNumberLocked || props.answers.has(FiscalOrganiserField.DeFactoAssociation)) {
        return;
    }
    const patch = new PatchMap() as PatchAnswers;
    setDeFactoAssociation(patch, isDeFactoAssociation.value);
    emit('patch', patch);
}, { immediate: true });

// A de facto association has no number from 2026: a reference number would go to Belcotax as its company number
watch([companyNumberRecord, companyNumber], () => {
    if (companyNumberRecord.value || !companyNumber.value || props.companyNumberLocked) {
        return;
    }
    otherNumbers.set(true, companyNumber.value);
    const patch = new PatchMap() as PatchAnswers;
    setCompanyNumber(patch, null);
    emit('patch', patch);
}, { immediate: true });
</script>
