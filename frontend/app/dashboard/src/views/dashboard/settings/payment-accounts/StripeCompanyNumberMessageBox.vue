<template>
    <STMessageBox v-if="company.resolvedLegalForm === CompanyLegalForm.UnincorporatedAssociation" variant="warning" data-testid="stripe-company-number-warning">
        {{ $t('Stripe zal je ondernemingsnummer vragen. Een feitelijke vereniging heeft er geen: laat dat veld leeg en ga gewoon door.') }}
    </STMessageBox>
</template>

<script lang="ts" setup>
import type { Company } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';

defineProps<{
    company: Company;
}>();
</script>
