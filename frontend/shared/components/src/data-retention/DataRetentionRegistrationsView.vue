<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" data-testid="data-retention-registrations-view" @save="save">
        <h1>{{ title }}</h1>
        <p>{{ $t('Na de termijn wordt een inschrijving verwijderd, met haar antwoorden. Aanrekeningen en betalingen volgen hun eigen termijn. De termijn start op het einde van de inschrijving: bij uitschrijving, of anders op het einde van de groep of het werkjaar. Bij een inschrijving die nooit afgerond werd, start de termijn op de dag dat ze aangemaakt werd.') }}</p>

        <p class="info-box">
            {{ $t('Aanrekeningen en betalingen tonen nog voor welke groep iemand betaalde, ook na het verwijderen van de inschrijving. Kijk daarom ook de termijn van betalingen na.') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <hr>
        <h2>{{ $t('Alle inschrijvingen') }}</h2>
        <p>{{ $t('Deze termijn geldt voor elke inschrijving, tenzij je hieronder een kortere termijn kiest.') }}</p>
        <STInputBox :title="$t('Verwijderen na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.Registrations)" :error-box="errors.errorBox">
            <DataRetentionMonthsInput v-model="baseMonths" data-testid="data-retention-registrations" />
        </STInputBox>

        <hr>
        <h2>{{ $t('Sneller verwijderen') }}</h2>
        <p>{{ $t('Vink aan wat sneller verwijderd moet worden dan alle inschrijvingen.') }}</p>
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
                :override-label="$t('Sneller verwijderen.')"
                :error-box="errors.errorBox"
                @update:model-value="editor.setOwnTerm(row.key, $event)"
            />
        </STList>

        <template v-if="eventTypes.length">
            <hr>
            <h2>{{ $t('Per soort activiteit') }}</h2>
            <p>{{ $t('Vink aan welke soorten activiteiten nog sneller verwijderd moeten worden.') }}</p>
            <STList>
                <DataRetentionOverrideRow
                    v-for="type of eventTypes"
                    :key="type.key"
                    :model-value="editor.getOwnTerm(type.key)"
                    :term-key="type.key"
                    :name="type.name"
                    :parent-term="eventsTerm"
                    :base-label="eventTypeBaseLabel"
                    :override-label="$t('Sneller verwijderen.')"
                    :error-box="errors.errorBox"
                    @update:model-value="editor.setOwnTerm(type.key, $event)"
                />
            </STList>
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import type { DataRetentionSettings } from '@stamhoofd/structures';
import {
    DataRetentionKey,
    formatDataRetentionMonths,
    getDataRetentionEventTypeKey,
    getDataRetentionTermName,
    getDefaultDataRetentionTerm,
} from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import { useFreshAction } from '#auth/useFreshAction.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import SaveView from '#navigation/SaveView.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';
import DataRetentionOverrideRow from './DataRetentionOverrideRow.vue';
import { DataRetentionTermsEditor } from './DataRetentionTermsEditor';
import { saveDataRetentionTerms } from './dataRetentionRequests';
import { getDataRetentionErrorBox, showDataRetentionSavedToast, getDataRetentionErrorField, useDataRetentionContext } from './useDataRetention';

const props = defineProps<{
    settings: DataRetentionSettings;
    onSaved: (settings: DataRetentionSettings) => void;
}>();

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const pop = usePop();
const runFresh = useFreshAction();
const retentionContext = useDataRetentionContext();

const title = $t('Inschrijvingen');
const editor = new DataRetentionTermsEditor(props.settings);
const saving = ref(false);

const baseMonths = computed({
    get: () => editor.getOwnTerm(DataRetentionKey.Registrations) ?? getDefaultDataRetentionTerm(DataRetentionKey.Registrations) ?? 120,
    set: (months: number) => editor.setOwnTerm(DataRetentionKey.Registrations, months),
});
const baseTerm = computed(() => editor.getTerm(DataRetentionKey.Registrations, retentionContext.value));
const eventsTerm = computed(() => editor.getTerm(DataRetentionKey.Events, retentionContext.value));

const baseLabel = computed(() => $t('Zoals alle inschrijvingen ({term}).', { term: formatDataRetentionMonths(baseTerm.value) }));
const eventTypeBaseLabel = computed(() => editor.getOwnTerm(DataRetentionKey.Events) === null
    ? baseLabel.value
    : $t('Zoals activiteiten ({term}).', { term: formatDataRetentionMonths(eventsTerm.value) }));

const kinds = computed(() => [
    { key: DataRetentionKey.Events as string, keeps: null },
    { key: DataRetentionKey.WaitingLists as string, keeps: null },
    { key: DataRetentionKey.Invitations as string, keeps: $t('Vanaf de dag dat de uitnodiging aangemaakt werd.') },
].map(row => ({ ...row, name: getDataRetentionTermName(row.key, retentionContext.value) })));

/**
 * Only at the platform: in Stamhoofd itself there are no types of events.
 */
const eventTypes = computed(() => retentionContext.value.eventTypes.map(type => ({
    key: getDataRetentionEventTypeKey(type.id),
    name: type.name,
})));

const hasChanges = computed(() => editor.hasChanges);

async function save() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;

    try {
        const changes = editor.getChanges();
        // Children that are not changed can still conflict with a shorter term of their parent
        const visibleKeys = [...kinds.value.map(k => k.key), ...eventTypes.value.map(t => t.key)]
            .filter(key => editor.getOwnTerm(key) !== null);
        editor.validate([...changes.map(c => c.key), ...visibleKeys], retentionContext.value);

        const hasShorterTerms = editor.hasShorterTerms(retentionContext.value);
        const settings = await runFresh(() => saveDataRetentionTerms(context.value, owner, changes));
        props.onSaved(settings);
        showDataRetentionSavedToast(hasShorterTerms);
        await pop({ force: true });
    } catch (e) {
        errors.errorBox = getDataRetentionErrorBox(e);
    }
    saving.value = false;
}

async function shouldNavigateAway() {
    if (!hasChanges.value) {
        return true;
    }
    return await CenteredMessage.confirm($t('%A0'), $t('%4X'));
}

defineExpose({
    shouldNavigateAway,
});
</script>
