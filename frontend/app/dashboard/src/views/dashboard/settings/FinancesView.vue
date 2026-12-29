<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <div v-if="!canManageFinances || outstandingBalance" class="st-view">
            <STNavigationBar :title="$t(`%tx`)" />

            <main>
                <h1>
                    {{ $t('%tx') }}
                </h1>
                <BillingWarningBox v-if="canManageFinances" />
                <StripeWarningBox @open="$navigate(Routes.PaymentAccounts)" />
                <MollieAccountWarningBox @open="$navigate(Routes.PaymentAccounts)" />

                <p class="style-description-block">
                    <I18nComponent :t="$t('%ZlL')">
                        <template #button="{content}">
                            <a class="inline-link" :href="LocalizedDomains.getDocs('boekhoudingsmodule')" target="_blank">
                                {{ content }}
                            </a>
                        </template>
                    </I18nComponent>
                </p>

                <template v-if="organization?.meta.packages.useMembers">
                    <hr>

                    <h2>{{ $t('%1JH') }}</h2>
                    <p>
                        {{ $t('%Zlh') }}
                    </p>
                </template>

                <STList class="illustration-list">
                    <STListItem v-if="canManageFinances" :selectable="true" class="left-center" @click="$navigate(Routes.Export)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/diagram.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('%Zlg') }}
                        </h2>
                        <p class="style-description">
                            {{ $t("%ZjT") }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem :selectable="true" class="left-center right-stack" data-testid="open-transfers-table" @click="$navigate(Routes.Transfers)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/check-bank.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('%96') }}
                        </h2>
                        <p class="style-description">
                            {{ $t('%97') }}
                        </p>
                        <template #right>
                            <STCountBadge v-if="openTransfersCount" :count="openTransfersCount" variant="error" data-testid="open-transfers-count" />
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem v-if="canManageFinances" :selectable="true" class="left-center" @click="$navigate(Routes.Payments)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/creditcards.svg">
                        </template>
                        <h2 class="style-title-list">
                            {{ $t('%1Lo') }}
                        </h2>
                        <p class="style-description">
                            {{ $t('%98') }}
                        </p>
                        <template #right>
                            <span class="icon arrow-right-small gray" />
                        </template>
                    </STListItem>

                    <STListItem v-if="canViewSettlements" selectable left-align="center" data-testid="settlements-button" @click="$navigate(Routes.Settlements)">
                        <template #left>
                            <img src="@stamhoofd/assets/images/illustrations/bank.svg">
                        </template>
                        <STListItemTitle :title="$t('%Zj6')" :level="2" />
                        <p class="style-description">
                            {{ $t('%aQ2') }}
                        </p>
                        <template #right>
                            <STListItemArrow />
                        </template>
                    </STListItem>
                </STList>

                <template v-if="canViewReceivableBalances">
                    <hr>
                    <h2>{{ $t('%1LA') }}</h2>
                    <p>{{ $t('%Zls') }}</p>

                    <STList class="illustration-list">
                        <STListItem :selectable="true" class="left-center right-stack" data-testid="open-receivable-balances-table" @click="$navigate(Routes.ReceivableBalance)">
                            <template #left>
                                <img src="@stamhoofd/assets/images/illustrations/account-balance.svg">
                            </template>
                            <h2 class="style-title-list">
                                {{ $feature('organization-receivable-balances') ? $t('%Zlv') : $t('%Zlo') }}
                            </h2>
                            <p class="style-description">
                                {{ $t('%ZlV', {organization: organization!.name}) }}
                            </p>
                            <template #right>
                                <STCountBadge v-if="receivableBalancesCount" :count="receivableBalancesCount" variant="error" data-testid="receivable-balances-count" />
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>

                        <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.BalanceItems)">
                            <template #left>
                                <img src="@stamhoofd/assets/images/illustrations/box.svg">
                            </template>
                            <h2 class="style-title-list">
                                {{ $t('%1Ls') }}
                            </h2>
                            <p class="style-description">
                                {{ $t('%ZdC') }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </STList>
                </template>

                <div v-if="organization?.meta.invoicesEnabled && canManageFinances" class="container">
                    <hr>
                    <h2>{{ $t('%1JA') }}</h2>

                    <STList class="illustration-list">
                        <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.Invoices)">
                            <template #left>
                                <img src="@stamhoofd/assets/images/illustrations/transfer.svg">
                            </template>
                            <h2 class="style-title-list">
                                {{ $t('%1JR') }}
                            </h2>
                            <p class="style-description">
                                {{ $t('%1JS') }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </STList>
                </div>

                <template v-if="canManageFinances && outstandingBalance && !salesDisabled">
                    <div v-for="item of outstandingBalance.organizations" :key="item.organization.id" class="container">
                        <hr>
                        <h2>{{ $t('%NH', {organization: item.organization.name}) }}</h2>
                        <p v-if="$isPlatform">
                            {{ $t('%NI', {organization: item.organization.name}) }}
                        </p>

                        <STList class="illustration-list">
                            <STListItem :selectable="true" class="left-center right-stack" @click="$navigate(Routes.PayableBalanceItems, {params: {uri: item.organization.uri}})">
                                <template #left>
                                    <img src="@stamhoofd/assets/images/illustrations/outstanding-amount.svg">
                                </template>
                                <h2 class="style-title-list">
                                    {{ $t('%76') }}
                                </h2>
                                <p class="style-description">
                                    {{ $t('%NJ') }}
                                </p>

                                <p v-if="BalanceItem.getOutstandingBalance(item.balanceItems).pricePending > 0" class="style-description">
                                    {{ $t('%NK', {price: formatPrice(BalanceItem.getOutstandingBalance(item.balanceItems).pricePending)}) }}
                                </p>

                                <template #right>
                                    <p class="style-price">
                                        {{ formatPrice(BalanceItem.getOutstandingBalance(item.balanceItems.filter(b => b.isDue)).priceOpen) }}
                                    </p>
                                    <span class="icon arrow-right-small gray" />
                                </template>
                            </STListItem>

                            <STListItem :selectable="true" class="left-center" @click="$navigate(Routes.PayableBalance, {params: {uri: item.organization.uri}})">
                                <template #left>
                                    <img src="@stamhoofd/assets/images/illustrations/transfer.svg">
                                </template>
                                <h2 class="style-title-list">
                                    {{ item.organization.meta.invoicesEnabled ? $t('%1S7') : $t('%NL') }}
                                </h2>
                                <p class="style-description">
                                    {{ item.organization.meta.invoicesEnabled ? $t('%1QW') : $t('%NM', {organization: item.organization.name}) }}
                                </p>
                                <template #right>
                                    <span class="icon arrow-right-small gray" />
                                </template>
                            </STListItem>

                            <STListItem v-if="$isPlatform && item.organization.id === platform.membershipOrganizationId" :selectable="true" class="left-center" @click="$navigate(Routes.PlatformMemberships)">
                                <template #left>
                                    <img src="@stamhoofd/assets/images/illustrations/membership.svg">
                                </template>
                                <h2 class="style-title-list">
                                    {{ $t('%1Nt') }}
                                </h2>
                                <p class="style-description">
                                    {{ $t('%Zwp') }}
                                </p>
                                <template #right>
                                    <span class="icon arrow-right-small gray" />
                                </template>
                            </STListItem>

                            <STListItem v-if="!$isPlatform" :selectable="true" class="left-center" @click="$navigate(Routes.Packages)">
                                <template #left>
                                    <img src="@stamhoofd/assets/images/illustrations/stock.svg">
                                </template>
                                <h2 class="style-title-list">
                                    {{ $t('%1HV') }}
                                </h2>
                                <p class="style-description">
                                    {{ $t('%1HW') }}
                                </p>
                                <template #right>
                                    <span class="icon arrow-right-small gray" />
                                </template>
                            </STListItem>
                        </STList>
                    </div>
                </template>

                <template v-if="canExportSettlements || canSyncSettlements">
                    <hr>
                    <h2>{{ $t('%K5') }}</h2>
                    <STList class="illustration-list">
                        <STListItem v-if="canExportSettlements" :selectable="true" class="left-center" @click="$navigate(Routes.SettlementsExport)">
                            <template #left>
                                <img src="@stamhoofd/assets/images/illustrations/bank.svg">
                            </template>
                            <h2 class="style-title-list">
                                {{ $t('%Zk2') }}
                            </h2>
                            <p class="style-description">
                                {{ $t('%Zjx') }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>

                        <STListItem v-if="canSyncSettlements" :selectable="true" class="left-center" @click="$navigate(Routes.SettlementsSync)">
                            <template #left>
                                <img src="@stamhoofd/assets/images/illustrations/sync.svg">
                            </template>
                            <h2 class="style-title-list">
                                {{ $t('%Zjz') }}
                            </h2>
                            <p class="style-description">
                                {{ $t('%Zk8') }}
                            </p>
                            <template #right>
                                <span class="icon arrow-right-small gray" />
                            </template>
                        </STListItem>
                    </STList>
                </template>
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { defineRoute, useNavigate } from '@stamhoofd/browser-navigation';
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { useGlobalEventListener } from '@stamhoofd/components/hooks/useGlobalEventListener';
import { useOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { BalanceItem, DetailedPayableBalance, DetailedPayableBalanceCollection, PaymentStatus } from '@stamhoofd/structures';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STCountBadge from '@stamhoofd/ui/typography/STCountBadge.vue';
import type { Ref } from 'vue';
import { computed, ref, watch } from 'vue';
import { useSalesDisabled } from '@stamhoofd/components/hooks/useSalesDisabled.ts';
import MollieAccountWarningBox from '@stamhoofd/components/mollie/MollieAccountWarningBox.vue';
import StripeWarningBox from '@stamhoofd/components/stripe/StripeWarningBox.vue';

import { openTransfersDefaultFilter, transferMethods } from '../payments/openTransfersFilters';
import { PRO_FORMA_INVOICES_CHANGED } from './credits/useProFormaInvoices';
import { useFinancesCounts } from './hooks/useFinancesCounts';
import BillingWarningBox from './packages/BillingWarningBox.vue';

enum Routes {
    Transfers = 'Transfers',
    Export = 'Export',
    Payments = 'Payments',
    Settlements = 'Settlements',
    BalanceItems = 'BalanceItems',
    Invoices = 'Invoices',
    PayableBalanceItems = 'PayableBalanceItems',
    PayableBalance = 'PayableBalance',
    ReceivableBalance = 'ReceivableBalance',
    Packages = 'pakketten',
    PlatformMemberships = 'PlatformMemberships',
    SettlementsExport = 'SettlementsExport',
    SettlementsSync = 'SettlementsSync',
    PaymentAccounts = 'betaal-accounts',
}

const isPlatform = STAMHOOFD.userMode === 'platform';
const salesDisabled = useSalesDisabled();

defineRoute({
    name: Routes.Transfers,
    url: 'overschrijvingen',
    component: async () => (await import('../payments/PaymentsTableView.vue')).default,
    defaultProperties() {
        return {
            methods: transferMethods,
            defaultFilter: openTransfersDefaultFilter,
        };
    },
});

defineRoute({
    name: Routes.Settlements,
    url: 'uitbetalingen',
    component: async () => (await import('../settlements/SettlementsTableView.vue')).default,
});

defineRoute({
    name: Routes.ReceivableBalance,
    url: 'openstaande-bedragen',
    component: async () => (await import('../receivable-balances/ReceivableBalancesTableView.vue')).default,
});

defineRoute({
    name: Routes.Payments,
    url: 'betalingen',
    component: async () => (await import('../payments/PaymentsTableView.vue')).default,
    defaultProperties() {
        return {
            defaultFilter: [
                {
                    status: {
                        $in: [
                            PaymentStatus.Succeeded,
                        ],
                    },
                },
                { price: { $neq: 0 } },
            ],
        };
    },
});

defineRoute({
    name: Routes.BalanceItems,
    url: 'balance-items',
    component: async () => (await import('../balance-items/BalanceItemsTableView.vue')).default,
});

defineRoute({
    name: Routes.Invoices,
    url: 'facturen',
    component: async () => (await import('../invoices/InvoicesTableView.vue')).default,
});

if (isPlatform) {
    defineRoute({
        name: Routes.PlatformMemberships,
        url: 'aansluitingen',
        component: async () => (await import('@stamhoofd/components/platform-memberships/PlatformMembershipsTableView.vue')).default,
    });
}

defineRoute({
    name: Routes.Export,
    url: 'exporteren',
    present: 'popup',
    component: async () => (await import('./administration/ConfigurePaymentExportView.vue')).default,
});

defineRoute({
    name: Routes.PayableBalanceItems,
    url: 'openstaand/@uri/items',
    present: 'popup',
    params: {
        uri: String,
    },
    component: async () => (await import('./PayableBalanceItemsView.vue')).default,
    async paramsToProps(params) {
        await (balancePromise ?? loadBalance());
        const item = outstandingBalance.value?.organizations.find(item => item.organization.uri === params.uri);

        if (!item) {
            throw new Error('Organization not found');
        }

        return {
            item,
            reload: async () => {
                await updateBalance();
                const newItem = outstandingBalance.value?.organizations.find(item => item.organization.uri === params.uri);
                if (!newItem) {
                    return DetailedPayableBalance.create({ organization: item.organization });
                }
                return newItem;
            },
        };
    },
    propsToParams(props) {
        return {
            params: {
                uri: props.item.organization.uri,
            },
        };
    },
});

defineRoute({
    name: Routes.PayableBalance,
    url: 'openstaand/@uri',
    present: 'popup',
    params: {
        uri: String,
    },
    component: async () => (await import('./BillingSettingsView.vue')).default,
    async paramsToProps(params) {
        await (balancePromise ?? loadBalance());
        const item = outstandingBalance.value?.organizations.find(item => item.organization.uri === params.uri);

        if (!item) {
            throw new Error('Organization not found');
        }

        return {
            item,
            reload: async () => {
                await updateBalance();
                const newItem = outstandingBalance.value?.organizations.find(item => item.organization.uri === params.uri);
                if (!newItem) {
                    return DetailedPayableBalance.create({ organization: item.organization });
                }
                return newItem;
            },
        };
    },
    propsToParams(props) {
        return {
            params: {
                uri: props.item.organization.uri,
            },
        };
    },
});

if (!isPlatform) {
    defineRoute({
        url: Routes.Packages,
        present: 'popup' as const,
        component: async () => (await import('./packages/PackageSettingsView.vue')).default,
    });

    defineRoute({
        name: Routes.SettlementsExport,
        url: 'uitbetalingen-export',
        present: 'popup',
        component: async () => (await import('./administration/SettlementExportView.vue')).default,
    });

    defineRoute({
        name: Routes.SettlementsSync,
        url: 'uitbetalingen-synchroniseren',
        present: 'popup',
        component: async () => (await import('./administration/SettlementSyncView.vue')).default,
    });
}

const auth = useAuth();
const $navigate = useNavigate();
const owner = useRequestOwner();
const context = useContext();
const errors = useErrors();
const organization = useOrganization();
const platform = usePlatform();
const outstandingBalance = ref(null) as Ref<DetailedPayableBalanceCollection | null>;
// Read from the context, because a refresh of the user or organization creates a new auth object
const canManageFinances = computed(() => context.value.auth.hasAccessRight(AccessRight.OrganizationFinanceDirector));

// Only full administrators can open the payment accounts
if (auth.hasFullAccess()) {
    defineRoute({
        url: Routes.PaymentAccounts,
        present: 'popup',
        component: async () => (await import('./PaymentSettingsView.vue')).default,
    });
}

// Platform tooling: only for full platform admins on the membership organization itself
const isMembershipOrganizationAdmin = computed(() => {
    return !isPlatform
        && !!platform.value.membershipOrganizationId
        && organization.value?.id === platform.value.membershipOrganizationId
        && auth.hasPlatformFullAccess();
});

const getFeatureFlag = useFeatureFlag();

// Any finance admin can export their own organization's stored settlements, behind the labs
// feature flag
const canExportSettlements = computed(() => {
    // The route only exists outside platform mode
    return !isPlatform && getFeatureFlag('settlements') && canManageFinances.value;
});

// The payouts of the own organization, behind the labs feature flag. Unlike the export also in platform mode
const canViewSettlements = computed(() => getFeatureFlag('settlements') && canManageFinances.value);

// Syncing is platform tooling: only for full platform admins on the membership organization
const canSyncSettlements = computed(() => {
    return isMembershipOrganizationAdmin.value && getFeatureFlag('settlements');
});

const canViewReceivableBalances = computed(() => !!organization.value?.meta.packages.useMembers && canManageFinances.value);

const { openTransfersCount, receivableBalancesCount } = useFinancesCounts({
    canViewReceivableBalances: () => canViewReceivableBalances.value,
});

let balancePromise: Promise<void> | null = null;

function loadBalance() {
    balancePromise = updateBalance().catch(reportCaughtException('browser.dashboard.finances_view'));
    return balancePromise;
}

watch(canManageFinances, (allowed) => {
    if (allowed) {
        void loadBalance();
    }
}, { immediate: true });

// Fetch balance
async function updateBalance() {
    errors.errorBox = null;

    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/organization/payable-balance/detailed',
            decoder: DetailedPayableBalanceCollection as Decoder<DetailedPayableBalanceCollection>,
            shouldRetry: true,
            owner,
            timeout: 5 * 60 * 1000,
        });

        outstandingBalance.value = response.data;
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

for (const event of ['payment-succeeded', PRO_FORMA_INVOICES_CHANGED]) {
    useGlobalEventListener(event, async () => {
        if (canManageFinances.value) {
            void loadBalance();
        }
    });
}

</script>
