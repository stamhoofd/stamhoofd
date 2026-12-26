<template>
    <STMessageBox v-if="company.resolvedLegalForm === CompanyLegalForm.UnincorporatedAssociation" variant="warning" data-testid="stripe-company-number-warning">
        {{ $t('%aJD') }}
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
