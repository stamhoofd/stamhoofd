<template>
    <SaveView :title="title" :loading="saving" :disabled="!hasChanges" data-testid="data-retention-audit-logs-view" @save="save">
        <h1>{{ title }}</h1>
        <p>{{ $t('Na de termijn worden regels uit het logboek verwijderd. Wordt iets verwijderd, zoals een lid, e-mail of account, dan verdwijnen de regels daarover meteen mee, ook als deze termijn nog niet verstreken is.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STInputBox :title="$t('Verwijderen na')" :error-fields="getDataRetentionErrorField(DataRetentionKey.AuditLogs)" :error-box="errors.errorBox">
            <DataRetentionMonthsInput v-model="baseMonths" data-testid="data-retention-audit-logs" />
        </STInputBox>

        <hr>
        <h2>{{ $t('Eigen termijn per soort') }}</h2>
        <p>{{ $t('Vink aan welke logregels een andere termijn krijgen dan de rest van het logboek: langer, bijvoorbeeld om misbruik of fraude te onderzoeken, of korter, bijvoorbeeld omdat ze veel persoonsgegevens bevatten.') }}</p>

        <STInputBox v-for="group of groups" :key="group.id" :title="group.name" class="max">
            <STList>
                <DataRetentionOverrideRow
                    v-for="row of group.types"
                    :key="row.key"
                    :model-value="editor.getOwnTerm(row.key)"
                    :term-key="row.key"
                    :name="row.name"
                    :parent-term="auditLogsTerm"
                    :base-label="baseLabel"
                    :override-label="$t('Eigen termijn.')"
                    :error-box="errors.errorBox"
                    @update:model-value="editor.setOwnTerm(row.key, $event)"
                />
            </STList>
        </STInputBox>

        <hr>
        <p class="style-description-small">
            {{ $t('Wijzigingen aan bewaartermijnen en de plannen om gegevens te wissen blijven altijd 5 jaar in het logboek staan.') }}
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import type { DataRetentionSettings } from '@stamhoofd/structures';
import {
    AuditLogType,
    AuditLogTypeGroup,
    DataRetentionKey,
    FixedRetentionAuditLogTypes,
    formatDataRetentionMonths,
    getAuditLogTypeGroup,
    getAuditLogTypeGroupName,
    getAuditLogTypeName,
    getDataRetentionAuditLogTypeKey,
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

const title = $t('Logboek');

/**
 * Every type that can have its own term, per group in the order of the groups.
 */
const groups = Object.values(AuditLogTypeGroup)
    .map(group => ({
        id: group,
        name: getAuditLogTypeGroupName(group),
        types: Object.values(AuditLogType)
            .filter(type => !FixedRetentionAuditLogTypes.includes(type) && getAuditLogTypeGroup(type) === group)
            .map(type => ({ key: getDataRetentionAuditLogTypeKey(type), name: getAuditLogTypeName(type) })),
    }))
    .filter(group => group.types.length > 0);

const { editor, errors, saving, hasChanges, retentionContext, baseTerm, save, shouldNavigateAway } = useDataRetentionTermsForm(
    props,
    () => groups.flatMap(group => group.types.map(row => row.key)).filter(key => editor.getOwnTerm(key) !== null),
);

const baseMonths = baseTerm(DataRetentionKey.AuditLogs);
const auditLogsTerm = computed(() => editor.getTerm(DataRetentionKey.AuditLogs, retentionContext.value));
const baseLabel = computed(() => $t('Zoals het logboek ({term}).', { term: formatDataRetentionMonths(auditLogsTerm.value) }));

defineExpose({
    shouldNavigateAway,
});
</script>
