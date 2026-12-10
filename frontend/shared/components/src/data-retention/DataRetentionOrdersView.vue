<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" data-testid="data-retention-orders-view" @save="save">
        <h1>{{ title }}</h1>
        <p>{{ $t('Bij anonimiseren verdwijnen de gegevens van de klant en de antwoorden op vragenlijsten. Producten, bedragen en de status van de bestelling blijven bewaard. De termijn start op de besteldatum, of op de datum van het afhaalmoment of evenement als die later is.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :title="$t('Anonimiseren na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.Orders)" :error-box="errors.errorBox">
            <DataRetentionMonthsInput v-model="anonymizeMonths" data-testid="data-retention-orders" />
        </STInputBox>

        <hr>
        <h2>{{ $t('Sneller wissen') }}</h2>
        <p>{{ $t('Vink aan wat sneller gewist moet worden dan de termijn van anonimiseren.') }}</p>
        <STList>
            <DataRetentionOverrideRow
                v-for="field of orderFields"
                :key="field.key"
                :model-value="editor.getOwnTerm(field.key)"
                :term-key="field.key"
                :name="field.name"
                :parent-term="anonymizeTerm"
                :error-box="errors.errorBox"
                @update:model-value="editor.setOwnTerm(field.key, $event)"
            />
        </STList>

        <hr>
        <h2>{{ $t('Vragenlijsten van webshops') }}</h2>
        <STList v-if="recordCategories.length">
            <DataRetentionOverrideRow
                v-for="category of recordCategories"
                :key="category.key"
                :model-value="editor.getOwnTerm(category.key)"
                :term-key="category.key"
                :name="category.name"
                :parent-term="anonymizeTerm"
                :error-box="errors.errorBox"
                @update:model-value="editor.setOwnTerm(category.key, $event)"
            />
        </STList>
        <p v-else class="info-box">
            {{ $t('Er zijn nog geen vragenlijsten in jullie webshops.') }}
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { usePop } from '@stamhoofd/browser-navigation';
import type { DataRetentionSettings } from '@stamhoofd/structures';
import {
    DataRetentionKey,
    DataRetentionOrderField,
    getDataRetentionOrderFieldKey,
    getDataRetentionOrderFieldName,
    getDataRetentionOrderRecordCategoryKey,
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

const title = $t('Bestellingen');
const editor = new DataRetentionTermsEditor(props.settings);
const saving = ref(false);

const anonymizeMonths = computed({
    get: () => editor.getOwnTerm(DataRetentionKey.Orders) ?? getDefaultDataRetentionTerm(DataRetentionKey.Orders) ?? 36,
    set: (months: number) => editor.setOwnTerm(DataRetentionKey.Orders, months),
});
const anonymizeTerm = computed(() => editor.getTerm(DataRetentionKey.Orders, retentionContext.value));

const orderFields = Object.values(DataRetentionOrderField).map(field => ({
    key: getDataRetentionOrderFieldKey(field),
    name: getDataRetentionOrderFieldName(field),
}));

/**
 * Only the top-level record categories of each webshop. Record categories of products are supported by the server,
 * but webshops are loaded without their products here.
 */
const recordCategories = computed(() => retentionContext.value.webshops.flatMap(webshop => webshop.recordCategories.map((category) => {
    const key = getDataRetentionOrderRecordCategoryKey(webshop.id, category.id);
    return { key, name: getDataRetentionTermName(key, retentionContext.value) };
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
        // Children that are not changed can still conflict with a shorter term of anonymizing
        const visibleKeys = [...orderFields.map(f => f.key), ...recordCategories.value.map(c => c.key)]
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
