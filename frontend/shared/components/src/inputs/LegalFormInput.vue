<template>
    <STInputBox :label="$t('Rechtsvorm')" :error="error">
        <STDropdown v-model="model" width="full" :label="$t('Rechtsvorm')" :placeholder="$t('Kies een rechtsvorm')" :options="options" data-testid="legal-form" />
    </STInputBox>
</template>

<script lang="ts" setup>
import type { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { CompanyLegalFormHelper } from '@stamhoofd/structures/CompanyLegalForm.js';
import type { Country } from '@stamhoofd/types/Country';
import STDropdown from '@stamhoofd/ui/inputs/STDropdown.vue';
import STInputBox from '@stamhoofd/ui/inputs/STInputBox.vue';
import { computed } from 'vue';

const model = defineModel<CompanyLegalForm | null>({ required: true });

const props = defineProps<{
    country: Country;
    /** Already translated. */
    error?: string;
}>();

const options = computed(() => CompanyLegalFormHelper.registered.map(form => ({
    value: form,
    label: CompanyLegalFormHelper.getName(form, props.country),
})));
</script>
