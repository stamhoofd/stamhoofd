<template>
    <template v-if="isUsed">
        <p v-if="warning" :class="[warning.type + '-box', { 'with-button selectable': isFullAdministrator }]" @click="open">
            {{ warning.text }}

            <STButton v-if="isFullAdministrator" variant="text">
                {{ warning.action }}
            </STButton>
        </p>

        <MollieWarningBox v-if="isFullAdministrator" @reconnect="open" />
    </template>
</template>

<script setup lang="ts">
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import type { MollieOnboarding, PaymentConfiguration, PrivatePaymentConfiguration, StripeAccount } from '@stamhoofd/structures';
import { MollieStatus, PaymentMethod } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { computed } from 'vue';
import MollieWarningBox from './MollieWarningBox.vue';

const props = defineProps<{
    /** Only show problems of the payments of this webshop or these registrations. Every problem is shown without it. */
    config?: PaymentConfiguration;
    privateConfig?: PrivatePaymentConfiguration | null;
    /** Needed with `config`, because Stripe has priority. Undefined while they aren't loaded. */
    stripeAccounts?: StripeAccount[];
}>();

/** `open` asks the parent to open the payment accounts, where the account can be fixed. Only for full administrators. */
const emit = defineEmits<{ open: [] }>();

const organization = useOrganization();
const auth = useAuth();

const isFullAdministrator = computed(() => auth.hasFullAccess());

const isUsed = computed(() => {
    // The payment accounts hide Mollie when Buckaroo is set up, so there is nothing to fix there
    if (organization.value?.privateMeta?.buckarooSettings) {
        return false;
    }
    if (!props.config) {
        return true;
    }
    const stripeAccountId = props.privateConfig?.stripeAccountId;
    if (stripeAccountId && !props.stripeAccounts) {
        return false;
    }
    // Same order as getPaymentProviderFor: Mollie does what the selected Stripe account can't do
    const stripeMethods = props.stripeAccounts?.find(account => account.id === stripeAccountId)?.meta.paymentMethods ?? [];
    const methods = [PaymentMethod.Bancontact, PaymentMethod.iDEAL, PaymentMethod.CreditCard].filter(method => !stripeMethods.includes(method));
    return props.config.paymentMethods.some(method => methods.includes(method));
});

const warning = computed((): { text: string; type: 'warning' | 'info'; action?: string } | null => {
    const onboarding = organization.value?.privateMeta?.mollieOnboarding;
    if (!onboarding) {
        return null;
    }
    return isFullAdministrator.value ? getFullAdministratorWarning(onboarding) : getOtherAdministratorWarning(onboarding);
});

function getFullAdministratorWarning(onboarding: MollieOnboarding) {
    const inReview = onboarding.status === MollieStatus.InReview;

    // During the review there is nothing to fix, only to look at
    const view = $t('%1EY');
    const fix = $t('%1V8');

    if (!onboarding.canReceivePayments) {
        if (inReview) {
            return { type: 'warning' as const, text: $t('Je kan nog geen online betalingen ontvangen via Mollie. Mollie kijkt je gegevens nog na.'), action: view };
        }
        return { type: 'warning' as const, text: $t('Je kan nog geen online betalingen ontvangen via Mollie. Kijk na welke gegevens Mollie nog van je nodig heeft.'), action: fix };
    }

    if (!onboarding.canReceiveSettlements) {
        if (inReview) {
            return { type: 'warning' as const, text: $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Mollie kijkt je gegevens nog na.'), action: view };
        }
        return { type: 'warning' as const, text: $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Kijk na welke gegevens Mollie nog van je nodig heeft.'), action: fix };
    }

    if (onboarding.status === MollieStatus.NeedsData) {
        return { type: 'warning' as const, text: $t('%Ny'), action: fix };
    }

    if (inReview) {
        return { type: 'info' as const, text: $t('%Nz'), action: view };
    }

    return null;
}

/**
 * They can't open the payment accounts, but can alert a full administrator who doesn't use Stamhoofd often.
 *
 * The stored status only changes when a full administrator opens the payment accounts, so every warning asks for that.
 */
function getOtherAdministratorWarning(onboarding: MollieOnboarding) {
    if (!onboarding.canReceivePayments) {
        return { type: 'warning' as const, text: $t('Je kan nog geen online betalingen ontvangen via Mollie. Vraag een hoofdbeheerder om de betaalaccounts na te kijken.') };
    }
    if (!onboarding.canReceiveSettlements) {
        return { type: 'warning' as const, text: $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Vraag een hoofdbeheerder om de betaalaccounts na te kijken.') };
    }
    if (onboarding.status === MollieStatus.NeedsData) {
        return { type: 'warning' as const, text: $t('Mollie heeft nog gegevens nodig. Vraag een hoofdbeheerder om de betaalaccounts na te kijken.') };
    }
    if (onboarding.missingScopes.length > 0) {
        return { type: 'warning' as const, text: $t('Mollie moet opnieuw gekoppeld worden. Vraag een hoofdbeheerder om dat te doen bij de betaalaccounts.') };
    }
    // Nothing to do during a review, and they would keep seeing it after the review
    return null;
}

function open() {
    if (isFullAdministrator.value) {
        emit('open');
    }
}
</script>
