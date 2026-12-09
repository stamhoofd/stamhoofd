<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" :data-testid="'data-retention-term-view-' + termKey" @save="save">
        <h1>{{ title }}</h1>
        <p>{{ description }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :title="$t('Verwijderen na')" :error-fields="getDataRetentionErrorField(termKey)" :error-box="errors.errorBox">
            <DataRetentionMonthsInput v-model="months" :data-testid="'data-retention-term-' + termKey" />
        </STInputBox>

        <p v-if="note" class="style-description-small">
            {{ note }}
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import type { DataRetentionSettings } from '@stamhoofd/structures';

import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STInputBox from '#inputs/STInputBox.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';
import { getDataRetentionErrorField } from './useDataRetention';
import { useDataRetentionTermsForm } from './useDataRetentionTermsForm';

/**
 * A type of data with one term, such as emails or accounts.
 */
const props = withDefaults(defineProps<{
    settings: DataRetentionSettings;
    onSaved: (settings: DataRetentionSettings) => void;
    termKey: string;
    title: string;
    description: string;
    note?: string | null;
}>(), {
    note: null,
});

const { errors, saving, hasChanges, baseTerm, save, shouldNavigateAway } = useDataRetentionTermsForm(props);
const months = baseTerm(props.termKey);

defineExpose({
    shouldNavigateAway,
});
</script>
