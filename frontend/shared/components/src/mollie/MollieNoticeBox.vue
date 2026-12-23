<template>
    <p v-if="notice" class="warning-box">
        {{ notice }}
    </p>
</template>

<script setup lang="ts">
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { MollieStatus } from '@stamhoofd/structures';
import { computed } from 'vue';

const organization = useOrganization();
const auth = useAuth();

/**
 * For administrators who can't open the payment accounts: they can alert a full administrator who doesn't use Stamhoofd
 * often. Full administrators see MollieAccountWarningBox instead.
 *
 * The stored status only changes when a full administrator opens the payment accounts, so every text asks for that.
 */
const notice = computed((): string | null => {
    const onboarding = organization.value?.privateMeta?.mollieOnboarding;
    // Buckaroo replaces Mollie
    if (!onboarding || auth.hasFullAccess() || organization.value?.privateMeta?.buckarooSettings) {
        return null;
    }

    if (!onboarding.canReceivePayments) {
        return $t('Je kan nog geen online betalingen ontvangen via Mollie. Vraag een hoofdbeheerder om de betaalaccounts na te kijken.');
    }
    if (!onboarding.canReceiveSettlements) {
        return $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Vraag een hoofdbeheerder om de betaalaccounts na te kijken.');
    }
    if (onboarding.status === MollieStatus.NeedsData) {
        return $t('Mollie heeft nog gegevens nodig. Vraag een hoofdbeheerder om de betaalaccounts na te kijken.');
    }
    if (onboarding.missingScopes.length > 0) {
        return $t('Mollie moet opnieuw gekoppeld worden. Vraag een hoofdbeheerder om dat te doen bij de betaalaccounts.');
    }
    return null;
});
</script>
