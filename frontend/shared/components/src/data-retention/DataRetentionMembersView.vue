<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" data-testid="data-retention-members-view" @save="save">
        <h1>{{ title }}</h1>
        <p>{{ $t('Bij anonimiseren verdwijnen de naam, contactgegevens en antwoorden van een lid. Enkel de postcode en het geboortejaar blijven bewaard. De termijn start op het einde van de laatste inschrijving.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <template v-if="canSetMembers">
            <STInputBox :title="$t('Anonimiseren na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.Members)" :error-box="errors.errorBox">
                <DataRetentionMonthsInput v-model="anonymizeMonths" data-testid="data-retention-anonymize" />
            </STInputBox>

            <Checkbox v-model="deleteEnabled" data-testid="data-retention-delete-enabled">
                {{ $t('Leden volledig verwijderen') }}
            </Checkbox>
            <STInputBox v-if="deleteMonths !== null" :title="$t('Volledig verwijderen na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.MemberDeletion)" :error-box="errors.errorBox">
                <DataRetentionMonthsInput v-model="deleteMonths" />
            </STInputBox>
            <p v-else class="style-description-small">
                {{ $t('Nooit. Inschrijvingen, aansluitingen en documenten blijven bij het geanonimiseerde lid.') }}
            </p>
            <STErrorsInput v-if="deleteMonths === null" :error-fields="getDataRetentionErrorField(DataRetentionKey.MemberDeletion)" :error-box="errors.errorBox" />
            <p class="style-description-small">
                {{ $t('Leden die nooit ingeschreven waren, bijvoorbeeld door een onvoltooide inschrijving, worden altijd verwijderd {term} nadat ze aangemaakt zijn. Ze staan niet in je ledenlijst.', { term: formatDataRetentionMonths(DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS) }) }}
            </p>

            <hr>
            <h2>{{ $t('Sneller wissen') }}</h2>
            <p>
                {{ $t('Vink aan wat sneller gewist moet worden dan de termijn van anonimiseren. Die termijn start vanaf het einde van de laatste inschrijving waarvoor het gegeven gevraagd werd.') }}
                {{ $t('Je kan het gegeven ook wissen na een termijn vanaf de laatste keer dat het nagekeken werd. Gebruik dit enkel in uitzonderlijke gevallen, als je het gegeven niet nodig hebt zolang de inschrijving loopt: leden kijken hun gegevens pas opnieuw na als ze inschrijven en het langer dan 3 maanden geleden is.') }}
            </p>

            <STList>
                <DataRetentionOverrideRow
                    v-for="field of memberFields"
                    :key="field.key"
                    :model-value="editor.getOwnTerm(field.key)"
                    :term-key="field.key"
                    :name="field.name"
                    :keeps="field.keeps"
                    :parent-term="anonymizeTerm"
                    :error-box="errors.errorBox"
                    :allows-reviewed="canHaveReviewedDataRetentionTerm(field.key)"
                    :reviewed-months="editor.getReviewedTerm(field.key)"
                    @update:model-value="editor.setOwnTerm(field.key, $event)"
                    @update:reviewed-months="editor.setReviewedTerm(field.key, $event)"
                />
            </STList>
        </template>
        <p v-else class="info-box">
            {{ $t('De koepel stelt de termijnen van leden in: leden worden geanonimiseerd na {term}. Jullie eigen vragenlijsten kan je sneller laten wissen.', { term: formatDataRetentionMonths(anonymizeTerm) }) }}
        </p>

        <hr>
        <h2>{{ $t('Vragenlijsten') }}</h2>
        <STList v-if="recordCategories.length">
            <DataRetentionOverrideRow
                v-for="category of recordCategories"
                :key="category.key"
                :model-value="editor.getOwnTerm(category.key)"
                :term-key="category.key"
                :name="category.name"
                :parent-term="anonymizeTerm"
                :error-box="errors.errorBox"
                :allows-reviewed="true"
                :reviewed-months="editor.getReviewedTerm(category.key)"
                @update:model-value="editor.setOwnTerm(category.key, $event)"
                @update:reviewed-months="editor.setReviewedTerm(category.key, $event)"
            />
        </STList>
        <p v-else class="info-box">
            {{ $t('Er zijn nog geen vragenlijsten.') }}
        </p>

        <p class="info-box">
            {{ $t('Vragenlijsten van een groep stel je in bij die vragenlijst, in de instellingen van de groep.') }}
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import type { DataRetentionSettings } from '@stamhoofd/structures';
import {
    canHaveReviewedDataRetentionTerm,
    canSetDataRetentionTerm,
    DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS,
    DataRetentionKey,
    DataRetentionMemberField,
    formatDataRetentionMonths,
    getDataRetentionMemberFieldKey,
    getDataRetentionMemberFieldName,
    getDataRetentionRecordCategoryKey,
} from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import { useFreshAction } from '#auth/useFreshAction.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import STErrorsInput from '#errors/STErrorsInput.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import Checkbox from '#inputs/Checkbox.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import SaveView from '#navigation/SaveView.vue';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import DataRetentionMonthsInput from './DataRetentionMonthsInput.vue';
import DataRetentionOverrideRow from './DataRetentionOverrideRow.vue';
import { DataRetentionTermsEditor } from './DataRetentionTermsEditor';
import { saveDataRetentionTerms } from './dataRetentionRequests';
import { getDataRetentionErrorBox, showDataRetentionSavedToast, getDataRetentionErrorField, useDataRetentionContext, useDataRetentionLevel } from './useDataRetention';

const props = defineProps<{
    settings: DataRetentionSettings;
    onSaved: (settings: DataRetentionSettings) => void;
}>();

const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const pop = usePop();
const runFresh = useFreshAction();
const level = useDataRetentionLevel();
const retentionContext = useDataRetentionContext();

const title = $t('Leden');
const editor = new DataRetentionTermsEditor(props.settings);
const saving = ref(false);

const canSetMembers = computed(() => canSetDataRetentionTerm(DataRetentionKey.Members, level.value, STAMHOOFD.userMode, retentionContext.value));

function useTerm(key: string) {
    return computed({
        get: () => editor.getOwnTerm(key),
        set: (months: number | null) => editor.setOwnTerm(key, months),
    });
}

const anonymizeMonths = computed({
    get: () => editor.getOwnTerm(DataRetentionKey.Members) ?? 60,
    set: (months: number) => editor.setOwnTerm(DataRetentionKey.Members, months),
});
const anonymizeTerm = computed(() => editor.getTerm(DataRetentionKey.Members, retentionContext.value));

const deleteMonths = useTerm(DataRetentionKey.MemberDeletion);
const deleteEnabled = computed({
    get: () => deleteMonths.value !== null,
    set: (enabled: boolean) => {
        deleteMonths.value = enabled ? Math.max(anonymizeTerm.value ?? 0, 120) : null;
    },
});

const memberFields = Object.values(DataRetentionMemberField).map(field => ({
    key: getDataRetentionMemberFieldKey(field),
    name: getDataRetentionMemberFieldName(field),
    keeps: field === DataRetentionMemberField.Address
        ? $t('De postcode blijft bewaard.')
        : field === DataRetentionMemberField.BirthDay
            ? $t('Het geboortejaar blijft bewaard.')
            : null,
}));

/**
 * Only the top-level record categories of this level. Sub-categories and single questions are not in the screen.
 */
const recordCategories = computed(() => retentionContext.value.recordCategories
    .map(entry => ({ key: getDataRetentionRecordCategoryKey(entry.category.id), name: entry.category.name.toString() }))
    .filter(category => canSetDataRetentionTerm(category.key, level.value, STAMHOOFD.userMode, retentionContext.value)));

const hasChanges = computed(() => editor.hasChanges);

async function save() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;

    try {
        const changes = editor.getChanges();
        // Children that are not changed can still conflict with a shorter term of members
        const visibleKeys = [...(canSetMembers.value ? memberFields.map(f => f.key) : []), ...recordCategories.value.map(c => c.key)]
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
