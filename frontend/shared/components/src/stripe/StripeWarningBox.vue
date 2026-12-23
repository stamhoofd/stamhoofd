<template>
    <p v-for="(stripeWarning, index) of stripeWarnings" :key="'stripe-warning-'+index" :class="stripeWarning.type + '-box'" class="with-button selectable" @click="emit('open')">
        {{ stripeWarning.summary }}

        <STButton variant="text">
            {{ stripeWarning.type === 'info' ? $t('%1EY') : $t('%1V8') }}
        </STButton>
    </p>
</template>

<script setup lang="ts">
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useVisibilityChange } from '#hooks/useVisibilityChange.ts';
import { StripeAccount } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { computed, ref } from 'vue';
import type { Ref } from 'vue';

/** `open` asks the parent to open the payment accounts, where the account can be fixed. */
const emit = defineEmits<{ open: [] }>();

const context = useContext();
const owner = useRequestOwner();
const auth = useAuth();

const stripeAccounts = ref([]) as Ref<StripeAccount[]>;
let lastLoad = 0;
const stripeWarnings = computed(() => {
    return stripeAccounts.value.flatMap(({ warning, name }) => {
        if (!warning) {
            return [];
        }
        // With multiple accounts, the name tells which one has the problem
        const summary = stripeAccounts.value.length > 1 && name ? `${name}: ${warning.summary}` : warning.summary;
        return [{ type: warning.type, summary }];
    });
});

loadStripeAccounts().catch(reportCaughtException('browser.components.stripe_warning_box'));

// The account can be fixed in the payment accounts that open on top of this view, or in another tab
useVisibilityChange(loadStripeAccounts, undefined, false, { onFocusChange: true });

/**
 * Only reads the stored accounts: Stripe webhooks keep those up to date, and the payment accounts view refreshes them.
 */
async function loadStripeAccounts() {
    if (!auth.hasFullAccess()) return;

    // Loads can overlap: only the answer to the last one counts
    const load = ++lastLoad;

    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/stripe/accounts',
            decoder: new ArrayDecoder(StripeAccount as Decoder<StripeAccount>),
            owner,
        });
        if (load !== lastLoad) {
            return;
        }
        stripeAccounts.value = response.data;
    } catch (e) {
        reportBrowserException('browser.components.stripe_warning_box', e);
        console.error(e);
    }
}
</script>
