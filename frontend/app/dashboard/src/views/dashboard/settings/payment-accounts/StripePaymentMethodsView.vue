<template>
    <SaveView :title="title" :loading="saving" :save-text="$t('%16p')" save-icon-right="arrow-right" prefer-large-button @save="goNext">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Kies enkel wat je nodig hebt, dan vraagt Stripe minder gegevens. Je kan dit later nog wijzigen.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <StripePaymentMethodsInput v-model="paymentMethods" />
    </SaveView>
</template>

<script lang="ts" setup>
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { PaymentMethod } from '@stamhoofd/structures';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref, watch } from 'vue';
import StripePaymentMethodsInput from './StripePaymentMethodsInput.vue';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    draft: ConnectStripeBody;
    defaultMethods: PaymentMethod[];
    nextHandler: () => Promise<void>;
}>();

const title = $t('Welke betaalmethodes wil je aanbieden?');
const errors = useErrors();
const saving = ref(false);
const paymentMethods = ref(props.draft.paymentMethods ?? props.defaultMethods);

watch(paymentMethods, (methods) => {
    props.draft.paymentMethods = methods;
}, { immediate: true });

useStripeOnboardingStep('payment-methods', goNext);

async function goNext() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    saving.value = true;
    try {
        await props.nextHandler();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
