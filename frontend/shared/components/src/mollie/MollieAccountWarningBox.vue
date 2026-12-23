<template>
    <template v-if="showWarnings">
        <p v-if="warning" :class="warning.type + '-box'" class="with-button selectable" @click="emit('open')">
            {{ warning.text }}

            <STButton variant="text">
                {{ warning.action }}
            </STButton>
        </p>

        <MollieWarningBox @reconnect="emit('open')" />
    </template>
</template>

<script setup lang="ts">
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { MollieStatus } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { computed } from 'vue';
import MollieWarningBox from './MollieWarningBox.vue';

/** `open` asks the parent to open the payment accounts, where the account can be fixed. */
const emit = defineEmits<{ open: [] }>();

const organization = useOrganization();
const auth = useAuth();

// The payment accounts hide Mollie when Buckaroo is set up, so there is nothing to fix there
const showWarnings = computed(() => auth.hasFullAccess() && !organization.value?.privateMeta?.buckarooSettings);

const warning = computed((): { text: string; type: 'warning' | 'info'; action: string } | null => {
    const onboarding = organization.value?.privateMeta?.mollieOnboarding;
    if (!onboarding) {
        return null;
    }
    const inReview = onboarding.status === MollieStatus.InReview;

    // During the review there is nothing to fix, only to look at
    const view = $t('%1EY');
    const fix = $t('%1V8');

    if (!onboarding.canReceivePayments) {
        if (inReview) {
            return { type: 'warning', text: $t('Je kan nog geen online betalingen ontvangen via Mollie. Mollie kijkt je gegevens nog na.'), action: view };
        }
        return { type: 'warning', text: $t('Je kan nog geen online betalingen ontvangen via Mollie. Kijk na welke gegevens Mollie nog van je nodig heeft.'), action: fix };
    }

    if (!onboarding.canReceiveSettlements) {
        if (inReview) {
            return { type: 'warning', text: $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Mollie kijkt je gegevens nog na.'), action: view };
        }
        return { type: 'warning', text: $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Kijk na welke gegevens Mollie nog van je nodig heeft.'), action: fix };
    }

    if (onboarding.status === MollieStatus.NeedsData) {
        return { type: 'warning', text: $t('%Ny'), action: fix };
    }

    if (inReview) {
        return { type: 'info', text: $t('%Nz'), action: view };
    }

    return null;
});
</script>
