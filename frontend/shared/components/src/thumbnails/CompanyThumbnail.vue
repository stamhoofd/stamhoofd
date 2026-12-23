<template>
    <STThumbnail
        :icon="company.VATNumber || company.companyNumber ? 'company' : 'team'"
        variant="gray"
        :badge="isDefault ? 'success' : undefined"
        badge-variant="success"
        size="large"
    />
</template>

<script lang="ts" setup>
import type { Company } from '@stamhoofd/structures/Company.js';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

defineProps<{
    company: Company;
    /** Shows a green check on the default company of an organization. */
    isDefault?: boolean;
}>();
</script>
