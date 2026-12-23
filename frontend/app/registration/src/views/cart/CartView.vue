<template>
    <section class="st-view" data-testid="cart-view">
        <STNavigationBar :title="$t(`%1DQ`)" />
        <main>
            <h1>
                {{ $t('%1DQ') }}
            </h1>

            <p v-if="cart.price">
                {{ $t('%X6') }}
            </p>
            <p v-else>
                {{ $t('%X7') }}
            </p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <p v-if="cart.isEmpty" class="info-box">
                {{ $t("%XA") }}
            </p>

            <template v-else>
                <STList>
                    <RegisterItemRow v-for="item in cart.items" :key="item.id" class="right-stack" :item="item" />
                    <BalanceItemCartItemRow v-for="item in visibleBalanceItems" :key="item.id" class="right-stack" :item="item" :checkout="checkout" />
                </STList>
                <PriceBreakdownBox :price-breakdown="checkout.getPriceBreakown({balanceItemDiscountsAction: {icon: 'info-circle', handler: showDiscountSheet}})" />

                <p class="style-button-bar right-align">
                    <LoadingButton :loading="loading || loadingBalances">
                        <button class="button primary" type="button" data-testid="go-to-checkout-button" @click="goToCheckout">
                            <span v-if="checkout.totalPrice">{{ $t('%X8') }}</span>
                            <span v-else>{{ $t('%X9') }}</span>

                            <span class="icon arrow-right" />
                        </button>
                    </LoadingButton>
                </p>
            </template>
        </main>
    </section>
</template>

<script setup lang="ts">
import BalanceItemCartItemRow from '@stamhoofd/components/members/components/group/BalanceItemCartItemRow.vue';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox';
import PriceBreakdownBox from '@stamhoofd/components/views/PriceBreakdownBox.vue';
import RegisterItemRow from '@stamhoofd/components/members/components/group/RegisterItemRow.vue';
import { startCheckout } from '@stamhoofd/components/members/checkout/startCheckout.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useMemberManager } from '@stamhoofd/frontend-application/MemberManager';
import { computed, onActivated, onMounted, ref } from 'vue';
import { usePositionableSheet } from '@stamhoofd/components/tables/usePositionableSheet';
import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';

import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { Request } from '@stamhoofd/common-networking';

const memberManager = useMemberManager();
const checkout = computed(() => memberManager.family.checkout);
const cart = computed(() => checkout.value.cart);
const errors = useErrors();
const context = useContext();
const navigate = useNavigationActions();
const owner = useRequestOwner(undefined, { cancelOnDeactivated: true });
const loading = ref(false);

const showDiscountsSeparately = computed(() => checkout.value.showDiscountsSeparately);
const visibleBalanceItems = computed(() => showDiscountsSeparately.value ? cart.value.balanceItems.filter(b => b.price >= 0) : cart.value.balanceItems);
const loadingBalancesFailed = ref(false);
let loadingBalancesPromise: Promise<void> | null = null;
const loadingBalances = computed(() => checkout.value.balanceItems === null && !loadingBalancesFailed.value);

onMounted(() => {
    checkout.value.updatePrices();

    try {
        errors.errorBox = null;
        checkout.value.validate({});
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
});
onActivated(() => {
    void updateBalances();
    checkout.value.updatePrices();
});

function updateBalances() {
    loadingBalancesPromise ??= loadBalances().finally(() => {
        loadingBalancesPromise = null;
    });
    return loadingBalancesPromise;
}

async function loadBalances() {
    loadingBalancesFailed.value = false;

    try {
        await memberManager.updateBalances(checkout.value, { owner });
    } catch (e) {
        if (!Request.isAbortError(e)) {
            loadingBalancesFailed.value = true;
        }
        errors.handle({ error: e });
    }
}

async function goToCheckout() {
    if (loading.value) {
        return;
    }

    loading.value = true;
    errors.errorBox = null;

    try {
        if (loadingBalancesPromise || loadingBalancesFailed.value || checkout.value.balanceItems === null) {
            // Wait for the outstanding balance, or try again when loading it failed earlier
            await updateBalances();

            if (loadingBalancesFailed.value || checkout.value.balanceItems === null) {
                return;
            }
        }

        await startCheckout({
            admin: false,
            checkout: checkout.value,
            context: context.value,
            displayOptions: { action: 'present', modalDisplayStyle: 'popup' },
        }, navigate);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}

const { presentPositionableSheet } = usePositionableSheet();

async function showDiscountSheet(event: MouseEvent) {
    await presentPositionableSheet(event, {
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('@stamhoofd/components/members/components/group/BalanceItemCartItemDiscountsSheet.vue'), {
                    items: cart.value.balanceItemDiscounts,
                }),
            }),
        ],
    }, { minimumHeight: 185, width: 500 });
}

</script>
