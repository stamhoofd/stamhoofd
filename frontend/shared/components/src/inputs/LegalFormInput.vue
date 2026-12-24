<template>
    <STInputBox :label="$t('Rechtsvorm')" :error="error">
        <STDropdown v-model="model" width="full" :label="$t('Rechtsvorm')" :placeholder="$t('Kies een rechtsvorm')" :options="options" data-testid="legal-form" />
    </STInputBox>
</template>

<script lang="ts" setup>
import { CompanyLegalForm, CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import { Country } from '@stamhoofd/types/Country';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import { computed } from 'vue';

const model = defineModel<CompanyLegalForm | null>({ required: true });

const props = defineProps<{
    country: Country;
    /** Already translated. */
    error?: string;
    /** Also offer an association without a company number. */
    includeUnregistered?: boolean;
}>();

const options = computed(() => CompanyLegalFormHelper.getAll(props.country)
    .filter(form => props.includeUnregistered || form !== CompanyLegalForm.UnincorporatedAssociation)
    .map(form => ({
        value: form,
        label: CompanyLegalFormHelper.getName(form, props.country),
        description: getDescription(form),
    })));

function getDescription(form: CompanyLegalForm) {
    if (form === CompanyLegalForm.UnincorporatedAssociation) {
        return props.country === Country.Netherlands ? $t('Zonder KVK-nummer') : $t('Zonder ondernemingsnummer');
    }
    if (form === CompanyLegalForm.PublicBody) {
        return $t('Zoals een gemeente of openbare school');
    }
    return CompanyLegalFormHelper.getAbbreviation(form, props.country) ?? undefined;
}
</script>
