<template>
    <SaveView :title="title" :loading="saving" :action="{ type: 'next', text: $t('%aLz') }" @save="save">
        <STTitle>{{ title }}</STTitle>
        <p>{{ hasExistingAccount ? $t('Log bij Stripe in met je bestaande login. Meestal stelt Stripe dan voor om de gegevens van je vereniging over te nemen. Je krijgt wel een nieuw, apart account.') : $t('%aJL') }}</p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STMessageBox v-if="!hasExistingAccount" variant="warning">
            {{ $t('%aIi') }}
            <template #button>
                <STButton variant="outline" size="small" icon="external" href="https://stripe.com/pricing" target="_blank">
                    {{ $t('%aJb') }}
                </STButton>
            </template>
        </STMessageBox>
        <STMessageBox class="separate-account" variant="warning" data-testid="separate-account-warning">
            {{ $t('%aMb') }}
        </STMessageBox>

        <STSeparator />
        <STTitle :level="2">
            {{ $t('%O7') }}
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
    /**
     * The organization already has a login at Stripe, on a platform where every account is a standard account. Otherwise
     * it chose a standard account instead of an account through us, which has other prices.
     */
    hasExistingAccount: boolean;
}>();

const title = props.hasExistingAccount ? $t('Je bestaande Stripe-account') : $t('%aNp');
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
