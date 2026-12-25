<template>
    <STDefinitionListItem v-if="!hideName" :label="customer.company ? $t('%1JI') : $t('%1Os')" :value="customer.dynamicName" copyable />
    <STDefinitionListItem v-if="customer.company?.VATNumber" :label="$t('%1CK')" :value="Formatter.VATNumber(customer.company.VATNumber)" copyable />
    <STDefinitionListItem v-else :label="$t('%wa')" :value="customer.company?.companyNumber" copyable />
    <STDefinitionListItem v-if="emails.length" :label="$t('%1FK')">
        <EmailAddresses :emails="emails" />
    </STDefinitionListItem>
    <STDefinitionListItem :label="$t('%2k')" :value="customer.phone" copyable />
    <STDefinitionListItem :label="$t('%Cn')" :value="customer.company?.address?.toString()" copyable />
    <STDefinitionListItem :label="$t('%ZcV')" :value="customer.company?.customPeppolEndpointId?.getShortLabel()" copyable />
</template>

<script lang="ts" setup>
import type { PaymentCustomer } from '@stamhoofd/structures';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import EmailAddresses from '#email/EmailAddresses.vue';

/** The rows of an STDefinitionList with the billing details of a payment or invoice. */
const props = defineProps<{
    customer: PaymentCustomer;
    /** The name is already shown above the list. */
    hideName?: boolean;
}>();

const emails = computed(() => Formatter.uniqueArray([props.customer.company?.administrationEmail, props.customer.email].filter(email => !!email) as string[]));
</script>
