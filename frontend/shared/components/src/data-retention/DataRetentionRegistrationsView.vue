<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" data-testid="data-retention-registrations-view" @save="save">
        <h1>{{ title }}</h1>
        <p>{{ $t('Na de termijn wordt een inschrijving geanonimiseerd. De termijn start op het einde van de inschrijvingsgroep of bij uitschrijving. Aanrekeningen en betalingen volgen hun eigen termijn en tonen nog voor welke groep iemand betaalde. Kijk daarom ook de termijn van betalingen na.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <hr>
        <h2>{{ $t('Alle inschrijvingen') }}</h2>
        <p>{{ $t('Deze termijn geldt voor elke inschrijving, tenzij je hieronder een kortere termijn kiest.') }}</p>
        <STInputBox :title="$t('Anonimiseren na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.Registrations)" :error-box="errors.errorBox">
            <DataRetentionMonthsInput v-model="baseMonths" data-testid="data-retention-registrations" />
        </STInputBox>

        <hr>
        <h2>{{ $t('Sneller wissen') }}</h2>
        <p>{{ $t('Vink aan wat sneller gewist moet worden dan alle inschrijvingen.') }}</p>
        <STList>
            <DataRetentionOverrideRow
                v-for="row of kinds"
                :key="row.key"
                :model-value="editor.getOwnTerm(row.key)"
                :term-key="row.key"
                :name="row.name"
                :keeps="row.keeps"
                :parent-term="baseTerm"
                :base-label="baseLabel"
                :override-label="row.overrideLabel"
                :error-box="errors.errorBox"
                @update:model-value="editor.setOwnTerm(row.key, $event)"
            />
        </STList>

        <template v-if="eventTypes.length">
            <hr>
            <h2>{{ $t('Per soort activiteit') }}</h2>
            <p>{{ $t('Vink aan welke soorten activiteiten nog sneller geanonimiseerd moeten worden.') }}</p>
            <STList>
                <DataRetentionOverrideRow
                    v-for="type of eventTypes"
                    :key="type.key"
                    :model-value="editor.getOwnTerm(type.key)"
                    :term-key="type.key"
                    :name="type.name"
                    :parent-term="eventsTerm"
                    :base-label="eventTypeBaseLabel"
                    :override-label="$t('Sneller anonimiseren.')"
                    :error-box="errors.errorBox"
                    @update:model-value="editor.setOwnTerm(type.key, $event)"
                />
            </STList>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import type { DataRetentionSettings } from '@stamhoofd/structures';
import {
    DataRetentionKey,
    formatDataRetentionMonths,
    getDataRetentionEventTypeKey,
    getDataRetentionTermName,
} from '@stamhoofd/structures';
import { computed } from 'vue';

import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';
import DataRetentionOverrideRow from './DataRetentionOverrideRow.vue';
import { getDataRetentionErrorField } from './useDataRetention';
import { useDataRetentionTermsForm } from './useDataRetentionTermsForm';

const props = defineProps<{
    settings: DataRetentionSettings;
    onSaved: (settings: DataRetentionSettings) => void;
}>();

const title = $t('Inschrijvingen');
const form = useDataRetentionTermsForm(
    props,
    () => [...kinds.value.map(k => k.key), ...eventTypes.value.map(t => t.key)],
);
const { editor, errors, saving, hasChanges, retentionContext, save, shouldNavigateAway } = form;
const baseMonths = form.baseTerm(DataRetentionKey.Registrations);
const baseTerm = computed(() => editor.getTerm(DataRetentionKey.Registrations, retentionContext.value));
const eventsTerm = computed(() => editor.getTerm(DataRetentionKey.Events, retentionContext.value));

const baseLabel = computed(() => $t('Zoals alle inschrijvingen ({term}).', { term: formatDataRetentionMonths(baseTerm.value) }));
const eventTypeBaseLabel = computed(() => editor.getOwnTerm(DataRetentionKey.Events) === null
    ? baseLabel.value
    : $t('Zoals activiteiten ({term}).', { term: formatDataRetentionMonths(eventsTerm.value) }));

// Invitations have no documents or counts to keep, so they are deleted instead of anonymized
const kinds = computed(() => [
    { key: DataRetentionKey.Events as string, keeps: null, overrideLabel: $t('Sneller anonimiseren.') },
    { key: DataRetentionKey.WaitingLists as string, keeps: null, overrideLabel: $t('Sneller anonimiseren.') },
    { key: DataRetentionKey.Invitations as string, keeps: $t('Vanaf de dag dat de uitnodiging aangemaakt werd.'), overrideLabel: $t('Sneller verwijderen.') },
].map(row => ({ ...row, name: getDataRetentionTermName(row.key, retentionContext.value) })));

/**
 * Only at the platform: in Stamhoofd itself there are no types of events.
 */
const eventTypes = computed(() => retentionContext.value.eventTypes.map(type => ({
    key: getDataRetentionEventTypeKey(type.id),
    name: type.name,
})));

defineExpose({
    shouldNavigateAway,
});
</script>
