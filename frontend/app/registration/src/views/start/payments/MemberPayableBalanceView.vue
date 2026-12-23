<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <PayableBalanceCollectionView v-if="payableBalanceCollection" :collection="payableBalanceCollection" :single-organization="false" :checkout-text="addToCartText" @checkout="checkout" />
    </LoadingViewTransition>
</template>

<script setup lang="ts">
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { Request } from '@stamhoofd/common-networking';
import { ComponentWithProperties, useDismiss, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useLoadOrganization } from '@stamhoofd/components/groups/hooks/useExternalOrganization';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform';
import LoadingViewTransition from '@stamhoofd/components/containers/LoadingViewTransition.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import PayableBalanceCollectionView from '@stamhoofd/components/payments/PayableBalanceCollectionView.vue';

import { useMemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { BalanceItem, BalanceItemPaymentDetailed, DetailedPayableBalance, RegisterCheckout } from '@stamhoofd/structures';
import { DetailedPayableBalanceCollection } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { ref } from 'vue';

const owner = useRequestOwner();
const context = useContext();
const errors = useErrors();
const payableBalanceCollection = ref(null) as Ref<DetailedPayableBalanceCollection | null>;
const memberManager = useMemberManager();
const show = useShow();
const platform = usePlatform();
const dismiss = useDismiss();
const addToCartText = $t('Toevoegen aan mandje');

updateBalance().catch(reportCaughtException('browser.registration.member_payable_balance_view'));

// Fetch balance
async function updateBalance() {
    try {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: '/user/payable-balance/detailed',
            decoder: DetailedPayableBalanceCollection as Decoder<DetailedPayableBalanceCollection>,
            shouldRetry: true,
            owner,
            timeout: 5 * 60 * 1000,
        });

        payableBalanceCollection.value = response.data;
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

let loadingCheckout = false;
async function checkout(item: DetailedPayableBalance) {
    if (loadingCheckout) {
        return;
    }
    loadingCheckout = true;

    try {
        const checkout = memberManager.family.checkout;
        const items = item.payableBalanceItems;

        if (items.length > 1) {
            return await show({
                components: [
                    AsyncComponent(() => import('@stamhoofd/components/payments/SelectBalanceItemsView.vue'), {
                        title: $t('%1Qf'),
                        saveText: addToCartText,
                        items,
                        isPayable: true,
                        openBalanceItems: item.balanceItems,
                        canCustomizeItemValue: (item: BalanceItem) => {
                            return item.organizationId !== platform.value.membershipOrganizationId;
                        },
                        saveHandler: async (navigate: NavigationActions, list: BalanceItemPaymentDetailed[]) => {
                            await loadDefaultOrganization(checkout, item);

                            // First clear
                            for (const g of items) {
                                checkout.removeBalanceItemByBalance(g);
                            }

                            // Then add
                            for (const g of list) {
                                if (g.price !== 0) {
                                    checkout.addBalanceItem(g.balanceItem, g.price);
                                }
                            }

                            await navigate.pop({ force: true });
                            await goToCheckout();
                        },
                    }),
                ],
            });
        }

        await loadDefaultOrganization(checkout, item);

        for (const g of items) {
            const open = g.priceOpen;

            if (open !== 0) {
                checkout.addBalanceItem(g, open);
            }
        }

        await goToCheckout();
    } catch (e) {
        if (!Request.isAbortError(e)) {
            Toast.fromError(e).show();
        }
    } finally {
        loadingCheckout = false;
    }
}

const loadOrganization = useLoadOrganization();

async function loadDefaultOrganization(checkout: RegisterCheckout, item: DetailedPayableBalance) {
    if (!checkout.defaultOrganization || checkout.defaultOrganization?.id !== item.organization.id) {
        const org = await loadOrganization(item.organization.id);
        checkout.defaultOrganization = org;
    }
}

async function goToCheckout() {
    Toast.success($t('%10h')).setIcon('basket').show();
    await dismiss({ force: true });
    await GlobalEventBus.sendEvent('selectTabById', 'cart');
}

</script>
