<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <STView v-if="credits" :title="title">
            <p>{{ $t('%agt') }}</p>

            <STMessageBox v-if="credits.pendingBalance > 0" data-testid="pending-credits">
                {{ $t('%ac8', { price: formatPrice(credits.pendingBalance) }) }}
            </STMessageBox>

            <STDefinitionList>
                <STDefinitionListItem :label="$t('%abg')" data-testid="credits-balance">
                    <STPrice :label="formatPrice(credits.balance)" :variant="credits.balance < 0 ? 'negative' : 'primary'" size="large" />
                </STDefinitionListItem>
            </STDefinitionList>

            <STSeparator />
            <STTitle :level="2">
                {{ $t('%abb') }}
            </STTitle>
            <STList data-testid="credits-usage">
                <STListItem v-for="usage of usages" :key="usage.title" left-align="center">
                    <template #left>
                        <STThumbnail size="large" :src="usage.logo" :fit="usage.logoFit" :variant="usage.logoFit === 'contain' ? 'white' : undefined" :icon="usage.icon" :badge="usage.supported ? 'success' : 'canceled'" :badge-variant="usage.supported ? 'success' : 'gray'" />
                    </template>
                    <STListItemTitle :title="usage.title" />
                    <STSecondaryText :label="usage.description" />
                </STListItem>
            </STList>

            <template v-if="credits.mutations.length > 0">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('%1bZ') }}
                </STTitle>

                <STList>
                    <STListItem v-for="mutation of credits.mutations" :key="mutation.id" left-align="center">
                        <template #left>
                            <STThumbnail size="large" :icon="mutation.type === CreditMutationType.Purchase ? 'ticket' : 'calculator'" />
                        </template>

                        <STListItemTitle :title="getMutationTitle(mutation)" />
                        <STSecondaryText v-if="mutation.description" :label="mutation.description" />
                        <STSecondaryText :label="formatDate(mutation.validAt, true)" />

                        <template #right>
                            <STPrice :label="(mutation.amount > 0 ? '+ ' : '') + formatPrice(mutation.amount)" :variant="mutation.amount < 0 ? 'negative' : undefined" />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template #toolbar-right>
                <STButton v-if="areCreditsEnabled(item.organization)" variant="primary" :loading="loading" data-testid="buy-credits" @click="buyCredits">
                    {{ $t('%abe') }}
                </STButton>
            </template>
        </STView>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import bancontactPayLogo from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import mollieLogo from '@stamhoofd/assets/images/partners/icons/mollie-square.png';
import stripeLogo from '@stamhoofd/assets/images/partners/icons/stripe-square.svg';
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useGlobalEventListener } from '@stamhoofd/components/hooks/useGlobalEventListener';
import { useVisibilityChange } from '@stamhoofd/components/hooks/useVisibilityChange';
import type { DetailedPayableBalance } from '@stamhoofd/structures';
import { getPaymentProviderName, OrganizationCheckout, PackagePurchases, PaymentProvider } from '@stamhoofd/structures';
import type { CreditMutation } from '@stamhoofd/structures/billing/CreditBalance.js';
import { CreditMutationType, MINIMUM_CREDITS_PURCHASE } from '@stamhoofd/structures/billing/CreditBalance.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { onMounted, ref } from 'vue';
import { PayBalanceMode } from '../packages/OrganizationCheckoutViewModel';
import { useStartOrganizationCheckout } from '../packages/useStartOrganizationCheckout';
import { useCreditBalance } from './useCreditBalance';
import { useCreditsEnabled } from './useCreditsEnabled';
import { PRO_FORMA_INVOICES_CHANGED } from './useProFormaInvoices';

const props = defineProps<{
    item: DetailedPayableBalance;
}>();

const title = $t('%aaR');
/** Mollie and Bancontact Pay withhold their costs themselves, so those never become an amount to pay */
const usages: { title: string; description: string; icon?: string; logo?: string; logoFit?: 'contain' | 'cover'; supported: boolean }[] = [
    {
        title: $t('%1Qj'),
        description: $t('%abw'),
        icon: 'box',
        supported: true,
    },
    {
        title: $t('%1UX'),
        description: $t('%adv'),
        icon: 'calculator',
        supported: true,
    },
    {
        title: $t('%aeD'),
        description: $t('%ads'),
        logo: stripeLogo,
        supported: true,
    },
    {
        title: $t('%af1'),
        description: $t('%aiN'),
        logo: mollieLogo,
        supported: false,
    },
    {
        title: $t('%abv', { provider: getPaymentProviderName(PaymentProvider.Payconiq) }),
        description: $t('%ah8'),
        logo: bancontactPayLogo,
        logoFit: 'contain',
        supported: false,
    },
];
const errors = useErrors();
const startOrganizationCheckout = useStartOrganizationCheckout();
const loading = ref(false);
const { credits, loadCredits } = useCreditBalance(props.item.organization.id);
const { areCreditsEnabled } = useCreditsEnabled();

const reload = () => {
    tryLoadCredits().catch(reportCaughtException('browser.dashboard.credits_view'));
};
onMounted(reload);
useVisibilityChange(reload);
useGlobalEventListener('payment-succeeded', reload);
useGlobalEventListener(PRO_FORMA_INVOICES_CHANGED, async () => reload());

async function tryLoadCredits() {
    try {
        await loadCredits();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

function getMutationTitle(mutation: CreditMutation) {
    if (mutation.type === CreditMutationType.Purchase) {
        return mutation.amount >= 0 ? $t('%acm') : $t('%af3');
    }
    return mutation.amount <= 0 ? $t('%Zw6') : $t('%ad5');
}

async function buyCredits() {
    if (loading.value) {
        return;
    }
    loading.value = true;
    try {
        await startOrganizationCheckout({
            payBalanceMode: PayBalanceMode.None,
            sellingOrganization: props.item.organization,
            checkout: OrganizationCheckout.create({
                // Can be changed in the first step
                purchases: PackagePurchases.create({ credits: MINIMUM_CREDITS_PURCHASE }),
            }),
            displayOptions: {
                action: 'present',
                modalDisplayStyle: 'popup',
            },
        });
    } finally {
        loading.value = false;
    }
}
</script>
