<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" data-testid="data-retention-documents-view" @save="save">
        <h1>{{ title }}</h1>
        <p>{{ $t('Na de termijn wordt een document verwijderd. De termijn start op het einde van het jaar waarvoor het document gemaakt werd, of anders op de dag dat het document aangemaakt werd.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <hr>
        <h2>{{ $t('Fiscale attesten') }}</h2>
        <p>{{ $t('Fiscale attesten moeten wettelijk minstens 10 jaar bewaard worden.') }}</p>
        <STInputBox :title="$t('Verwijderen na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.FiscalDocuments)" :error-box="errors.errorBox">
            <DataRetentionMonthsInput v-model="fiscalMonths" data-testid="data-retention-documents-fiscal" />
        </STInputBox>

        <hr>
        <h2>{{ $t('Andere documenten') }}</h2>
        <p>{{ $t('Bijvoorbeeld deelnameattesten.') }}</p>
        <STInputBox :title="$t('Verwijderen na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.OtherDocuments)" :error-box="errors.errorBox">
            <DataRetentionMonthsInput v-model="otherMonths" data-testid="data-retention-documents-other" />
        </STInputBox>
    </SaveView>
</template>

<script lang="ts" setup>
import type { DataRetentionSettings } from '@stamhoofd/structures';
import { DataRetentionKey } from '@stamhoofd/structures';

import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STInputBox from '#inputs/STInputBox.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';
import { getDataRetentionErrorField } from './useDataRetention';
import { useDataRetentionTermsForm } from './useDataRetentionTermsForm';

const props = defineProps<{
    settings: DataRetentionSettings;
    onSaved: (settings: DataRetentionSettings) => void;
}>();

const title = $t('Documenten');
const { errors, saving, hasChanges, baseTerm, save, shouldNavigateAway } = useDataRetentionTermsForm(props);

const fiscalMonths = baseTerm(DataRetentionKey.FiscalDocuments);
const otherMonths = baseTerm(DataRetentionKey.OtherDocuments);

defineExpose({
    shouldNavigateAway,
});
</script>
