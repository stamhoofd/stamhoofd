<template>
    <SaveView :title="title" :loading="saving" :disabled="hasAccount === undefined" :action="{ type: 'next' }" @save="goNext">
        <STTitle>{{ title }}</STTitle>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STRadioListItem
                v-model="hasAccount"
                :value="false"
                name="stripe-existing-account"
                :title="$t('Nee, nog niet')"
                :description="$t('We vullen je gegevens al zoveel mogelijk voor je in.')"
                :disabled="saving"
                data-testid="stripe-new-account"
            />
            <STRadioListItem
                v-model="hasAccount"
                :value="true"
                name="stripe-existing-account"
                :title="$t('Ja')"
                :description="$t('Je logt in bij Stripe en kan je gegevens daar overnemen.')"
                :disabled="saving"
                data-testid="stripe-existing-account"
            />
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { Organization, PaymentMethod } from '@stamhoofd/structures';
import type { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import type { MollieAccount } from '@stamhoofd/structures/MollieAccount.js';
import STRadioListItem from '@stamhoofd/ui/inputs/STRadioListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { ref } from 'vue';
import { removeStripeDraft } from './stripeDraftStorage';
import { useStripeOnboardingStep } from './useStripeOnboarding';

/**
 * Stripe only offers to reuse the data of an existing account when it matches what we fill in, so we have to know this
 * before we create the account: https://docs.stripe.com/connect/networked-onboarding
 */
const props = defineProps<{
    /** Creates an account with the data that we fill in, and opens Stripe. */
    createHandler: (body: ConnectStripeBody) => Promise<void>;
    /** Creates an account without any data, and opens Stripe. */
    createStandardHandler: (paymentMethods: PaymentMethod[]) => Promise<void>;
    patchOrganizationHandler: (patch: AutoEncoderPatchType<Organization>) => Promise<void>;
    /** Null when Mollie is not connected. */
    mollieAccount: MollieAccount | null;
}>();

const title = $t('Heeft je vereniging al een Stripe-account?');
const show = useShow();
const errors = useErrors();
const saving = ref(false);
/** Undefined until the user chooses, because the wrong choice is hard to correct at Stripe. */
const hasAccount = ref<boolean | undefined>();

useStripeOnboardingStep(null);

async function goNext() {
    if (saving.value || hasAccount.value === undefined) {
        return;
    }
    errors.errorBox = null;

    saving.value = true;
    try {
        await (hasAccount.value ? showExistingAccount() : showNewAccount());
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}

async function showExistingAccount() {
    await show({
        components: [
            AsyncComponent(() => import('./StripeStandardAccountView.vue'), {
                hasExistingAccount: true,
                createHandler: async (paymentMethods: PaymentMethod[]) => {
                    await props.createStandardHandler(paymentMethods);
                    await removeStripeDraft().catch(reportCaughtException('browser.dashboard.stripe_existing_account_view'));
                },
            }),
        ],
    });
}

async function showNewAccount() {
    await show({
        components: [
            AsyncComponent(() => import('./StripeCompanyView.vue'), {
                createHandler: props.createHandler,
                patchOrganizationHandler: props.patchOrganizationHandler,
                // Already chosen here
                createStandardHandler: null,
                mollieAccount: props.mollieAccount,
            }),
        ],
    });
}
</script>
