<template>
    <StripeWarningBox :config="config" :private-config="privateConfig" @loaded="stripeAccounts = $event" @open="emit('open')" />
    <MollieAccountWarningBox :config="config" :private-config="privateConfig" :stripe-accounts="stripeAccounts" @open="emit('open')" />
</template>

<script setup lang="ts">
import type { PaymentConfiguration, PrivatePaymentConfiguration, StripeAccount } from '@stamhoofd/structures';
import { shallowRef } from 'vue';

import MollieAccountWarningBox from '../mollie/MollieAccountWarningBox.vue';
import StripeWarningBox from '../stripe/StripeWarningBox.vue';

/**
 * The problems with the payment accounts that a webshop or the registrations use.
 */
defineProps<{
    config: PaymentConfiguration;
    privateConfig: PrivatePaymentConfiguration | null;
}>();

/** `open` asks the parent to open the payment accounts, where the account can be fixed. Only for full administrators. */
const emit = defineEmits<{ open: [] }>();

const stripeAccounts = shallowRef<StripeAccount[]>();
</script>
