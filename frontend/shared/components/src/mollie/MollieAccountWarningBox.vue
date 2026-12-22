<template>
    <template v-if="onboarding && showWarnings">
        <p v-if="!onboarding.canReceivePayments" class="warning-box with-button selectable" @click="emit('open')">
            <template v-if="onboarding.status === MollieStatus.InReview">
                {{ $t('Je kan nog geen online betalingen ontvangen via Mollie. Mollie kijkt je gegevens nog na.') }}
            </template>
            <template v-else>
                {{ $t('Je kan nog geen online betalingen ontvangen via Mollie. Kijk na welke gegevens Mollie nog van je nodig heeft.') }}
            </template>

            <button class="button text" type="button">
                {{ $t('%1V8') }}
            </button>
        </p>
        <p v-else-if="!onboarding.canReceiveSettlements" class="warning-box with-button selectable" @click="emit('open')">
            <template v-if="onboarding.status === MollieStatus.InReview">
                {{ $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Mollie kijkt je gegevens nog na.') }}
            </template>
            <template v-else>
                {{ $t('Je kan nog geen uitbetalingen ontvangen van Mollie. Kijk na welke gegevens Mollie nog van je nodig heeft.') }}
            </template>

            <button class="button text" type="button">
                {{ $t('%1V8') }}
            </button>
        </p>
        <p v-else-if="onboarding.status === MollieStatus.NeedsData" class="warning-box with-button selectable" @click="emit('open')">
            {{ $t('%Ny') }}

            <button class="button text" type="button">
                {{ $t('%1V8') }}
            </button>
        </p>
        <p v-else-if="onboarding.status === MollieStatus.InReview" class="info-box with-button selectable" @click="emit('open')">
            {{ $t('%Nz') }}

            <button class="button text" type="button">
                {{ $t('%1V8') }}
            </button>
        </p>

        <MollieWarningBox @reconnect="emit('open')" />
    </template>
</template>

<script setup lang="ts">
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { MollieStatus } from '@stamhoofd/structures';
import { computed } from 'vue';
import MollieWarningBox from './MollieWarningBox.vue';

/** `open` asks the parent to open the payment accounts, where the account can be fixed. */
const emit = defineEmits<{ open: [] }>();

const organization = useOrganization();
const auth = useAuth();

const onboarding = computed(() => organization.value?.privateMeta?.mollieOnboarding ?? null);

// The payment accounts hide Mollie when Buckaroo is set up, so there is nothing to fix there
const showWarnings = computed(() => auth.hasFullAccess() && !organization.value?.privateMeta?.buckarooSettings);
</script>
