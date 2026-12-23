<template>
    <p v-for="(stripeWarning, index) of stripeWarnings" :key="'stripe-warning-'+index" :class="[stripeWarning.type + '-box', { 'with-button selectable': isFullAdministrator }]" @click="open">
        {{ stripeWarning.text }}

        <STButton v-if="isFullAdministrator" variant="text">
            {{ stripeWarning.type === 'info' ? $t('%1EY') : $t('%1V8') }}
        </STButton>
    </p>
</template>

<script setup lang="ts">
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { useAuth } from '#hooks/useAuth.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useVisibilityChange } from '#hooks/useVisibilityChange.ts';
import type { PaymentConfiguration, PrivatePaymentConfiguration, StripeAccountWarning } from '@stamhoofd/structures';
import { PaymentMethod, PaymentProvider, StripeAccount } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import type { Ref } from 'vue';

const props = defineProps<{
    /** Only show problems of the payments of this webshop or these registrations. Every problem is shown without it. */
    config?: PaymentConfiguration;
    privateConfig?: PrivatePaymentConfiguration | null;
}>();

/** `open` asks the parent to open the payment accounts, where the account can be fixed. Only for full administrators. */
const emit = defineEmits<{ open: []; loaded: [accounts: StripeAccount[]] }>();

const context = useContext();
const owner = useRequestOwner();
const auth = useAuth();
const organization = useOrganization();

const stripeAccounts = ref([]) as Ref<StripeAccount[]>;
let lastLoad = 0;

const isFullAdministrator = computed(() => auth.hasFullAccess());
const stripeWarnings = computed(() => {
    return stripeAccounts.value.flatMap((account) => {
        const { name } = account;
        const warning = getWarning(account);
        if (!warning) {
            return [];
        }
        const text = isFullAdministrator.value ? warning.summary : getOtherAdministratorText(account, warning);
        // With multiple accounts, the name tells which one has the problem
        return [{ type: warning.type, text: stripeAccounts.value.length > 1 && name ? `${name}: ${text}` : text }];
    });
});

loadStripeAccounts().catch(reportCaughtException('browser.components.stripe_warning_box'));

// The account can be fixed in the payment accounts that open on top of this view, or in another tab
useVisibilityChange(loadStripeAccounts, undefined, false, { onFocusChange: true });

function getWarning(account: StripeAccount) {
    if (!props.config) {
        return account.warning;
    }
    const enabled = props.config.paymentMethods;
    const stripeMethods = [PaymentMethod.Bancontact, PaymentMethod.iDEAL, PaymentMethod.CreditCard, PaymentMethod.DirectDebit];
    if (props.privateConfig?.stripeAccountId !== account.id || !enabled.some(method => stripeMethods.includes(method))) {
        return undefined;
    }
    // Mollie can handle the methods that this account can't do
    const privateMeta = organization.value?.privateMeta;
    return account.getWarning(enabled.filter((method) => {
        const provider = privateMeta?.getPaymentProviderFor(method, account.meta) ?? PaymentProvider.Stripe;
        return provider === PaymentProvider.Stripe;
    }));
}

/**
 * They can't open the payment accounts, but can alert a full administrator who doesn't use Stamhoofd often.
 */
function getOtherAdministratorText({ stoppedSummary }: StripeAccount, { type, summary, deadline }: StripeAccountWarning) {
    if (type === 'info') {
        return summary;
    }
    const problem = deadline && !stoppedSummary
        ? $t('De gegevens bij Stripe moeten in orde zijn voor {date}.', { date: Formatter.date(deadline) })
        : summary;
    return `${problem} ${$t('Vraag een hoofdbeheerder om de betaalaccounts na te kijken.')}`;
}

function open() {
    if (isFullAdministrator.value) {
        emit('open');
    }
}

/**
 * Only reads the stored accounts: Stripe webhooks keep those up to date, and the payment accounts view refreshes them.
 */
async function loadStripeAccounts() {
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
        emit('loaded', response.data);
    } catch (e) {
        reportBrowserException('browser.components.stripe_warning_box', e);
        console.error(e);
    }
}
</script>
