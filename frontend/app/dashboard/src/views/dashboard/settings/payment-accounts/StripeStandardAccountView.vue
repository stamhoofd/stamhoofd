<template>
    <SaveView :title="title" :loading="saving" :save-text="$t('Doorgaan naar Stripe')" save-icon-right="arrow-right" prefer-large-button @save="save">
        <STTitle>{{ title }}</STTitle>
        <p>{{ $t('Je beheert dit account zelf in je Stripe Dashboard. Werk je al met Stripe? Log dan in met je bestaande login: Stripe voegt daar een nieuw account aan toe.') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STMessageBox variant="warning">
            {{ $t('Je betaalt de officiële tarieven van Stripe, rechtstreeks aan Stripe. De tarieven voor online betalingen die wij communiceren, gelden niet voor dit account.') }}
            <template #button>
                <STButton variant="outline" size="small" icon="external" href="https://stripe.com/pricing" target="_blank">
                    {{ $t('Tarieven van Stripe') }}
                </STButton>
            </template>
        </STMessageBox>
        <STMessageBox class="separate-account" variant="warning" data-testid="separate-account-warning">
            {{ $t('Maak altijd een nieuw account voor elk platform, bijvoorbeeld een subaccount van je bestaande Stripe-account. Komen er ook betalingen van buiten Stamhoofd op dit account, dan kunnen onze boekhoudtools de uitbetalingen nooit volledig koppelen aan je betalingen.') }}
        </STMessageBox>

        <STSeparator />
        <STTitle :level="2">
            {{ $t('Betaalmethodes') }}
        </STTitle>
        <StripePaymentMethodsInput v-model="paymentMethods" />
    </SaveView>
</template>

<script lang="ts" setup>
import { useDismiss } from '@stamhoofd/browser-navigation';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { PaymentMethod } from '@stamhoofd/structures';
import { StripePaymentMethodHelper } from '@stamhoofd/structures/StripePaymentMethod.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref } from 'vue';
import StripePaymentMethodsInput from './StripePaymentMethodsInput.vue';
import { useStripeOnboardingStep } from './useStripeOnboarding';

const props = defineProps<{
    /** Creates the account and opens Stripe. */
    createHandler: (paymentMethods: PaymentMethod[]) => Promise<void>;
}>();

const title = $t('Eigen Stripe-account');
useStripeOnboardingStep(null);
const organization = useRequiredOrganization();
const errors = useErrors();
const dismiss = useDismiss();
const saving = ref(false);
const paymentMethods = ref(StripePaymentMethodHelper.getDefaults(organization.value.address.country));

async function save() {
    if (saving.value) {
        return;
    }
    errors.errorBox = null;

    saving.value = true;
    try {
        await props.createHandler(paymentMethods.value);
        await dismiss({ force: true });
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

defineExpose({
    // Otherwise an error is not visible, or a second account can be created at the same time
    shouldNavigateAway: () => !saving.value,
});
</script>

<style scoped>
.separate-account {
    margin-top: 15px;
}
</style>
