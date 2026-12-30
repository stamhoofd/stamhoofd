<template>
    <div class="st-view">
        <STNavigationBar :title="title" />

        <main>
            <h1>{{ title }}</h1>

            <div class="split-inputs">
                <div>
                    <STInputBox :title="balanceTotal >= 0 ? $t('%76') : $t('%1Xl')">
                        <button class="style-price-big" type="button" @click="payBalance">
                            <span>
                                {{ formatPrice(Math.abs(balanceTotal)) }}
                            </span>
                            <span v-if="balanceTotal > 0" class="icon arrow-right" />
                        </button>
                    </STInputBox>
                    <p class="style-description-small">
                        {{ balanceTotal >= 0 ? $t('%1TU') : $t('%1bT') }}
                    </p>
                </div>
                <div v-if="credits && credits.balance !== 0" data-testid="billing-credits">
                    <STInputBox :title="$t('Credits')">
                        <button class="style-price-big" type="button" @click="$navigate(Routes.Credits)">
                            <span>{{ formatPrice(credits.balance) }}</span>
                            <span class="icon arrow-right" />
                        </button>
                    </STInputBox>
                    <p class="style-description-small">
                        {{ $t('Je openstaand bedrag wordt automatisch met je credits betaald.') }}
                    </p>
                </div>
            </div>

            <template v-if="item.organization.meta.registrationPaymentConfiguration.enableMandates">
                <hr>
                <h2 class="style-with-button">
                    <span>{{ $t('%1QF') }}</span>
                    <button v-tooltip="$t('%1Qg')" type="button" class="button icon add" @click="addCard" />
                </h2>
                <p v-if="!$isPlatform">
                    {{ $t('%1Qz') }}
                </p>

                <PayableBalanceMandatesBox :item="item" />
            </template>

            <template v-if="item.organization.meta.invoicesEnabled">
                <hr>
                <h2>{{ $t('%1Ke') }}</h2>
                <p>{{ $t('%1TB') }}</p>

                <button v-if="organization.meta.companies.length === 0" class="info-box selectable" type="button" @click="$navigate(Routes.Settings)">
                    <span>{{ $t('%1TK') }}</span>

                    <span class="button text">
                        {{ $t('%9H') }}
                    </span>
                </button>

                <STList v-else>
                    <CompanyRow :company="organization.meta.companies[0]" :selectable="true" @click="$navigate(Routes.Settings)">
                        <template #right>
                            <span class="icon edit gray" />
                        </template>
                    </CompanyRow>
                </STList>
            </template>

            <template v-if="proFormaInvoices.length > 0">
                <STSeparator />
                <STTitle :level="2">
                    {{ $t('Pro forma’s en openstaande facturen') }}
                </STTitle>
                <p>{{ $t('Open een pro forma om je bestelbonnummer aan te vullen, een factuur te krijgen of te betalen.') }}</p>

                <STList>
                    <STListItem v-for="proForma of proFormaInvoices" :key="proForma.id" selectable left-align="center" right-layout="stack" data-testid="pro-forma-row" @click="openProForma(proForma)">
                        <template #left>
                            <STThumbnail size="large" :icon="proForma.createdInvoice ? 'invoice' : 'pro-forma-invoice'" />
                        </template>
                        <STListItemTitle :title="proForma.createdInvoice ? $t('Factuur {number}', { number: proForma.createdInvoice.number ?? '' }) : $t('Pro forma factuur {number}', { number: proForma.number })" />
                        <STSecondaryText :label="getProFormaStatus(proForma)" />
                        <STSecondaryText :label="formatDate(proForma.createdAt, true)" />
                        <template #right>
                            <STPrice :label="formatPrice(proForma.invoice.totalWithVAT)" />
                            <STListItemArrow />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template v-if="pendingPayments.length > 0">
                <hr>
                <h2>{{ $t('%1OL') }}</h2>
                <p>{{ $t('%h6') }}</p>

                <STList>
                    <PaymentRow v-for="payment of pendingPayments" :key="payment.id" :payments="pendingPayments" :payment="payment" />
                </STList>
            </template>

            <template v-if="item.organization.meta.invoicesEnabled || showPackages">
                <hr>
                <h2>{{ $t('%1Rm') }}</h2>

                <STList>
                    <STListItem v-if="item.organization.meta.invoicesEnabled" :selectable="true" element-name="button" @click="$navigate(Routes.Invoices)">
                        <template #left>
                            <STThumbnail size="large" icon="invoice" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%1JA') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%1Sj') }}
                        </p>

                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem :selectable="true" element-name="button" @click="$navigate(Routes.Payments)">
                        <template #left>
                            <STThumbnail size="large" icon="bank" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%1JH') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%1Ql') }}
                        </p>

                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem v-if="areCreditsEnabled(item.organization)" selectable data-testid="credits-row" @click="$navigate(Routes.Credits)">
                        <template #left>
                            <STThumbnail size="large" icon="ticket" />
                        </template>
                        <STListItemTitle :title="$t('Credits')" />
                        <STSecondaryText :label="$t('Betaal Stamhoofd vooraf, ook met een bestelbon.')" />
                        <template #right>
                            <STListItemArrow />
                        </template>
                    </STListItem>

                    <STListItem v-if="showPackages" :selectable="true" element-name="button" @click="$navigate(Routes.Packages)">
                        <template #left>
                            <STThumbnail size="large" icon="box" />
                        </template>

                        <h3 class="style-title-list">
                            {{ $t('%1HV') }}
                        </h3>
                        <p class="style-description-small">
                            {{ $t('%1HW') }}
                        </p>

                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>
                </STList>
            </template>

            <template v-else>
                <hr>
                <h2>{{ $t('%1JH') }}</h2>

                <p v-if="succeededPayments.length === 0" class="info-box">
                    {{ $t('%h7') }}
                </p>

                <STList v-else>
                    <PaymentRow v-for="payment of succeededPayments" :key="payment.id" :payment="payment" :payments="succeededPayments" />
                </STList>
            </template>
        </main>
    </div>
</template>

<script setup lang="ts">
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Request } from '@stamhoofd/common-networking';
import { ComponentWithProperties, defineRoutes, NavigationController, useNavigate, usePresent } from '@stamhoofd/browser-navigation';
import CompanyRow from '@stamhoofd/components/companies/CompanyRow.vue';
import { useGlobalEventListener } from '@stamhoofd/components/hooks/useGlobalEventListener';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import { useVisibilityChange } from '@stamhoofd/components/hooks/useVisibilityChange';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import type { ProFormaInvoice } from '@stamhoofd/structures/billing/ProFormaInvoice.js';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STPrice from '@stamhoofd/ui/typography/STPrice.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import PayableBalanceMandatesBox from '@stamhoofd/components/payments/components/PayableBalanceMandatesBox.vue';
import PaymentRow from '@stamhoofd/components/payments/components/PaymentRow.vue';
import type { DetailedPayableBalance } from '@stamhoofd/structures';
import { BalanceItem, OrganizationCheckout, PaymentMethod } from '@stamhoofd/structures';
import { CreateMandateSettings } from '@stamhoofd/structures/checkout/CreateMandateSettings.js';
import { Sorter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, onMounted, ref } from 'vue';
import { useLoadPayableBalance } from './hooks/useLoadPayableBalance';
import { PayBalanceMode } from './packages/OrganizationCheckoutViewModel';
import { useStartOrganizationCheckout } from './packages/useStartOrganizationCheckout';
import { useCreditBalance } from './credits/useCreditBalance';
import { useCreditsEnabled } from './credits/useCreditsEnabled';
import { PRO_FORMA_INVOICES_CHANGED, useProFormaInvoices } from './credits/useProFormaInvoices';

const props = defineProps<{
    item: DetailedPayableBalance;
}>();

const organization = useRequiredOrganization();
const platform = usePlatform();
const startOrganizationCheckout = useStartOrganizationCheckout();
const loadPayableBalance = useLoadPayableBalance();

const showPackages = computed(() => {
    return STAMHOOFD.userMode === 'organization' && platform.value.membershipOrganizationId !== null
        && props.item.organization.id === platform.value.membershipOrganizationId;
});

const { areCreditsEnabled, areProFormaInvoicesEnabled } = useCreditsEnabled();
const { getProFormaInvoices } = useProFormaInvoices();
const proFormaInvoices = ref([]) as Ref<ProFormaInvoice[]>;
const present = usePresent();
const { credits, loadCredits } = useCreditBalance(props.item.organization.id);

async function loadCreditsIfEnabled() {
    if (areCreditsEnabled(props.item.organization)) {
        await loadCredits();
    }
}

async function loadProFormaInvoices() {
    if (!areProFormaInvoicesEnabled(props.item.organization)) {
        return;
    }
    try {
        proFormaInvoices.value = await getProFormaInvoices(props.item.organization.id);
    } catch (e) {
        if (!Request.isAbortError(e)) {
            Toast.fromError(e).show();
        }
    }
}

onMounted(() => {
    loadCreditsIfEnabled().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
    loadProFormaInvoices().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
});

useGlobalEventListener(PRO_FORMA_INVOICES_CHANGED, async () => {
    loadCreditsIfEnabled().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
    loadProFormaInvoices().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
    reload().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
});

function getProFormaStatus(proForma: ProFormaInvoice) {
    if (proForma.invoice.payments.some(p => p.method !== PaymentMethod.Transfer)) {
        return $t('Online betaling bezig');
    }
    return proForma.createdInvoice || proForma.invoice.payments.length > 0 ? $t('Wacht op betaling') : $t('Wacht op bestelbonnummer of betaling');
}

async function openProForma(proForma: ProFormaInvoice) {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: proForma.createdInvoice
                    ? AsyncComponent(() => import('./credits/UnpaidInvoiceView.vue'), {
                            proForma,
                            sellingOrganization: props.item.organization,
                        })
                    : AsyncComponent(() => import('./credits/ProFormaInvoiceView.vue'), {
                            proForma,
                            sellingOrganization: props.item.organization,
                        }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

useGlobalEventListener('payment-succeeded', async () => {
    loadCreditsIfEnabled().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
    loadProFormaInvoices().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
    reload().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
});

useVisibilityChange(() => {
    loadCreditsIfEnabled().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
    loadProFormaInvoices().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
    reload().catch(reportCaughtException('browser.dashboard.billing_settings_view'));
});

const balanceTotal = computed(() => BalanceItem.getOutstandingBalance(props.item.balanceItems.filter(b => b.isDue)).priceOpen);

async function reload() {
    try {
        const payable = await loadPayableBalance(props.item.organization.id);
        props.item.deepSet(payable);
    } catch (e) {
        if (Request.isAbortError(e)) {
            return;
        }
        Toast.fromError(e).show();
    }
}

const title = props.item.organization.meta.invoicesEnabled ? $t('%1S7') : $t('%1QB');

enum Routes {
    Payments = 'betalingen',
    Credits = 'credits',
    Invoices = 'facturen',
    Settings = 'instellingen',
    Items = 'items',
    Packages = 'functionaliteiten',
}

defineRoutes([
    {
        url: Routes.Payments,
        component: async () => (await import('@stamhoofd/components/payments/PayableBalancePaymentsView.vue')).default,
        present: 'popup',
        defaultProperties() {
            return {
                item: props.item,
            };
        },
    },
    {
        url: Routes.Invoices,
        component: async () => (await import('@stamhoofd/components/payments/PayableInvoicesView.vue')).default,
        present: 'popup',
        defaultProperties() {
            return {
                item: props.item,
            };
        },
    },
    {
        url: Routes.Settings,
        component: async () => (await import('@stamhoofd/components/organizations/GeneralSettingsView.vue')).default,
        present: 'popup',
    },
    {
        url: Routes.Items,
        component: async () => (await import('./PayableBalanceItemsView.vue')).default,
        present: 'popup',
        defaultProperties() {
            return {
                item: props.item,
            };
        },
    },
    {
        url: Routes.Credits,
        component: async () => (await import('./credits/CreditsView.vue')).default,
        present: 'popup',
        defaultProperties() {
            return {
                item: props.item,
            };
        },
    },
    {
        url: Routes.Packages,
        component: async () => (await import('./packages/PackageSettingsView.vue')).default,
        present: 'popup',
    },
]);

const $navigate = useNavigate();

const pendingPayments = computed(() => {
    // Listed as a pro forma invoice already
    const listed = proFormaInvoices.value.flatMap(proForma => proForma.invoice.payments.map(p => p.id));
    return props.item.payments.filter(p => p.isPending && !listed.includes(p.id)).sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt));
});

const succeededPayments = computed(() => {
    return props.item.payments.filter(p => !p.isPending).sort((a, b) => Sorter.byDateValue(a.createdAt, b.createdAt));
});

async function addCard() {
    await startOrganizationCheckout({
        payBalanceMode: PayBalanceMode.Optional,
        forceNewMandate: true,
        sellingOrganization: props.item.organization,
        payableBalance: props.item,
        checkout: OrganizationCheckout.create({
            createMandate: CreateMandateSettings.create({
                saveAsDefault: true,
            }),
        }),
        displayOptions: {
            action: 'present',
            modalDisplayStyle: 'popup',
        },
    });
}

async function payBalance() {
    const payable = props.item.payableBalanceItems.filter(b => b.isDue);
    if (payable.length === 0) {
        return;
    }

    const existing = proFormaInvoices.value.find(p => !p.createdInvoice && p.invoice.payments.length === 0
        && p.invoice.items.some(i => payable.some(b => b.id === i.balanceItemId)));
    if (existing && !await CenteredMessage.confirm({
        title: $t('Je hebt al een pro forma voor dit bedrag'),
        description: $t('Open pro forma {number} om ze te betalen. Betaal je op een andere manier, dan vervalt ze.', { number: existing.number }),
        confirmText: $t('Toch anders betalen'),
        destructive: false,
    })) {
        return;
    }

    await startOrganizationCheckout({
        payBalanceMode: PayBalanceMode.Recommended,
        sellingOrganization: props.item.organization,
        payableBalance: props.item,
        checkout: OrganizationCheckout.create({}),
        displayOptions: {
            action: 'present',
            modalDisplayStyle: 'popup',
        },
    });
}

</script>
