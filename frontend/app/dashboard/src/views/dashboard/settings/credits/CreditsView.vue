<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <STView v-if="credits" :title="title">
            <p>{{ $t('Met credits betaal je Stamhoofd vooraf. Nieuwe aanrekeningen worden er automatisch mee betaald, zonder dat je telkens een betaling of bestelbon nodig hebt.') }}</p>

            <STMessageBox v-if="pendingCredits > 0" data-testid="pending-credits">
                {{ $t('Er wachten nog {price} credits op betaling. Je vindt de pro forma of factuur bij Facturen en betaalinstellingen.', { price: formatPrice(pendingCredits) }) }}
            </STMessageBox>

            <STMessageBox v-if="credits.blockedBalance > 0" variant="warning" data-testid="blocked-credits">
                {{ $t('Je kan {price} credits tijdelijk niet gebruiken, omdat je btw-gegevens veranderd zijn. We kregen een melding en zetten dit voor je recht.', { price: formatPrice(credits.blockedBalance) }) }}
            </STMessageBox>

            <STDefinitionList>
                <STDefinitionListItem :label="$t('Beschikbaar')" data-testid="credits-balance">
                    <STPrice :label="formatPrice(credits.balance)" :variant="credits.balance < 0 ? 'negative' : 'primary'" size="large" />
                </STDefinitionListItem>
            </STDefinitionList>

            <STSeparator />
            <STTitle :level="2">
                {{ $t('Waarvoor kan je credits gebruiken?') }}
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
                    {{ $t('Geschiedenis') }}
                </STTitle>

                <STList>
                    <STListItem v-for="mutation of credits.mutations" :key="mutation.id" left-align="center">
                        <template #left>
                            <STThumbnail size="large" :icon="mutation.type === CreditMutationType.Purchase ? 'ticket' : 'calculator'" />
                        </template>

                        <STListItemTitle :title="getMutationTitle(mutation)" />
                        <STSecondaryText v-if="mutation.description" :label="mutation.description" />
                        <STSecondaryText :label="formatDate(mutation.createdAt, true)" />

                        <template #right>
                            <STPrice :label="(mutation.amount > 0 ? '+ ' : '') + formatPrice(mutation.amount)" :variant="mutation.amount < 0 ? 'negative' : undefined" />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template #toolbar-right>
                <STButton variant="primary" :loading="loading" data-testid="buy-credits" @click="buyCredits">
                    {{ $t('Credits aankopen') }}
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
import { PRO_FORMA_INVOICES_CHANGED, useProFormaInvoices } from './useProFormaInvoices';

const props = defineProps<{
    item: DetailedPayableBalance;
}>();

const title = $t('Credits');
/** Mollie and Bancontact Pay withhold their costs themselves, so those never become an amount to pay */
const usages: { title: string; description: string; icon?: string; logo?: string; logoFit?: 'contain' | 'cover'; supported: boolean }[] = [
    {
        title: $t('Pakketten'),
        description: $t('Zoals de ledenadministratie.'),
        icon: 'box',
        supported: true,
    },
    {
        title: $t('Servicekosten'),
        description: $t('Voor de tickets en producten die je verkoopt, met elke betaalmethode.'),
        icon: 'calculator',
        supported: true,
    },
    {
        title: $t('Transactiekosten van Stripe'),
        description: $t('Met genoeg credits houden we niets meer in van je uitbetalingen.'),
        logo: stripeLogo,
        supported: true,
    },
    {
        title: $t('Niet voor transactiekosten van Mollie'),
        description: $t('Mollie houdt die zelf in.'),
        logo: mollieLogo,
        supported: false,
    },
    {
        title: $t('Niet voor transactiekosten van {provider}', { provider: getPaymentProviderName(PaymentProvider.Payconiq) }),
        description: $t('Bancontact Pay houdt die zelf in.'),
        logo: bancontactPayLogo,
        logoFit: 'contain',
        supported: false,
    },
];
const errors = useErrors();
const startOrganizationCheckout = useStartOrganizationCheckout();
const loading = ref(false);
const { credits, loadCredits } = useCreditBalance(props.item.organization.id);
const { getProFormaInvoices } = useProFormaInvoices();
const { areProFormaInvoicesEnabled } = useCreditsEnabled();
/** Requested, but not paid yet */
const pendingCredits = ref(0);

const reload = () => {
    tryLoadCredits().catch(reportCaughtException('browser.dashboard.credits_view'));
};
onMounted(reload);
useVisibilityChange(reload);
useGlobalEventListener('payment-succeeded', reload);
useGlobalEventListener(PRO_FORMA_INVOICES_CHANGED, async () => reload());

async function tryLoadCredits() {
    try {
        const [proFormas] = await Promise.all([
            areProFormaInvoicesEnabled(props.item.organization) ? getProFormaInvoices(props.item.organization.id) : [],
            loadCredits(),
        ]);
        pendingCredits.value = proFormas.reduce((sum, proForma) => sum + proForma.credits, 0);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

function getMutationTitle(mutation: CreditMutation) {
    if (mutation.type === CreditMutationType.Purchase) {
        return mutation.amount >= 0 ? $t('Aankoop') : $t('Aankoop teruggedraaid');
    }
    return mutation.amount <= 0 ? $t('Gebruikt') : $t('Teruggekregen');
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
