<template>
    <STInputBox :label="$t('%aOC')" :error="error">
        <STDropdown v-model="model" width="full" :label="$t('%aOC')" :placeholder="$t('%aQ9')" :options="options" data-testid="legal-form" />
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
        return props.country === Country.Netherlands ? $t('%aOV') : $t('%aPa');
    }
    if (form === CompanyLegalForm.PublicBody) {
        return $t('%aQg');
    }
    return CompanyLegalFormHelper.getAbbreviation(form, props.country) ?? undefined;
}
</script>
