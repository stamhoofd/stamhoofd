<template>
    <div class="st-view cart-view">
        <STNavigationBar :title="title" />
        <main class="flex">
            <h1 class="larger">
                {{ title }}
            </h1>

            <p v-if="cart.items.length === 0" class="info-box">
                {{ $t('%Xp') }}
            </p>

            <p v-for="code of checkout.discountCodes" :key="code.id" class="discount-box icon label">
                <span>{{ $t('%1MX') }} <span class="style-discount-code">{{ code.code }}</span></span>

                <button class="button icon trash" type="button" :aria-label="$t('Kortingscode verwijderen')" @click="deleteCode(code)" />
            </p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <STList>
                <CartItemRow v-for="cartItem of cart.items" :key="cartItem.id" :cart-item="cartItem" :cart="cart" :webshop="webshop" :editable="true" :admin="false" @edit="editCartItem(cartItem)" @delete="deleteItem(cartItem)" @amount="setCartItemAmount(cartItem, $event)" />
            </STList>

            <div class="style-button-bar">
                <button type="button" class="button text" data-testid="cart-add-more-button" @click="() => pop()">
                    <span class="icon add" />
                    <span v-if="cart.items.length > 0">{{ $t('%Xq') }}</span>
                    <span v-else>{{ $t('%Xr') }}</span>
                </button>
            </div>

            <AddDiscountCodeBox v-if="webshop.meta.allowDiscountCodeEntry" :apply-code="applyCode" />
            <PriceBreakdownBox :price-breakdown="checkout.priceBreakown" />
        </main>

        <STToolbar v-if="cart.items.length > 0">
            <template #right>
                <LoadingButton :loading="loading">
                    <button class="button primary" type="button" data-testid="cart-checkout-button" @click="goToCheckout">
                        <span>{{ $t('%Xs') }}</span>
                        <span class="icon arrow-right" />
                    </button>
                </LoadingButton>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ComponentWithProperties, NavigationController, usePop, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import AddDiscountCodeBox from '@stamhoofd/components/views/AddDiscountCodeBox.vue';
import CartItemRow from '@stamhoofd/components/views/CartItemRow.vue';

import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import LoadingButton from '@stamhoofd/components/navigation/LoadingButton.vue';
import PriceBreakdownBox from '@stamhoofd/components/views/PriceBreakdownBox.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import STToolbar from '@stamhoofd/components/navigation/STToolbar.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import type { CartItem, DiscountCode } from '@stamhoofd/structures';
import { computed, onMounted, ref } from 'vue';
import { useCheckoutManager } from '../../composables/useCheckoutManager';
import { useCheckoutContinue } from '../../composables/useCheckoutContinue';
import { useWebshopManager } from '../../composables/useWebshopManager';

import { CheckoutStepsManager } from './CheckoutStepsManager';

const title = $t('%1DQ');
const loading = ref(false);

const errors = useErrors();
const present = usePresent();
const pop = usePop();

const checkoutManager = useCheckoutManager();
const webshopManager = useWebshopManager();
const navigationActions = useNavigationActions();
const cart = computed(() => checkoutManager.cart);
const checkout = computed(() => checkoutManager.checkout);
const webshop = computed(() => webshopManager.webshop);

useCheckoutContinue(goToCheckout);

async function goToCheckout() {
    if (loading.value) {
        return;
    }

    loading.value = true;
    errors.errorBox = null;

    try {
        await CheckoutStepsManager.for(checkoutManager).goNext(undefined, navigationActions);
    } catch (e) {
        reportBrowserException('browser.webshop.cart_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    }
    loading.value = false;
}

function deleteCode(code: DiscountCode) {
    checkoutManager.removeCode(code);
}

function deleteItem(cartItem: CartItem) {
    checkoutManager.cart.removeItem(cartItem);
    checkoutManager.checkout.update(webshop.value);
    checkoutManager.saveCart();
}

function setCartItemAmount(cartItem: CartItem, amount: number) {
    cartItem.amount = amount;
    checkoutManager.checkout.update(webshop.value);
    checkoutManager.saveCart();
}

async function applyCode(code: string) {
    return await checkoutManager.applyCode(code);
}

function editCartItem(cartItem: CartItem) {
    present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('@stamhoofd/components/views/CartItemView.vue'), {
                    cartItem: cartItem.clone(),
                    oldItem: cartItem,
                    cart: checkoutManager.cart,
                    webshop: webshopManager.webshop,
                    checkout: checkoutManager.checkout,
                    saveHandler: (cartItem: CartItem, oldItem: CartItem | null, component: any) => {
                        component?.dismiss({ force: true });
                        if (oldItem) {
                            checkoutManager.cart.replaceItem(oldItem, cartItem);
                        } else {
                            checkoutManager.cart.addItem(cartItem);
                        }
                        errors.errorBox = null;
                        checkoutManager.saveCart();
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'sheet',
    }).catch(reportCaughtException('browser.navigation.present'));
}

onMounted(() => {
    check().catch(reportCaughtException('browser.webshop.cart_view'));
});

async function check() {
    try {
        await webshopManager.reload();
    } catch (e) {
        // Possible: but don't skip validation
        reportBrowserException('browser.webshop.cart_view', e);
        console.error(e);
    }

    try {
        cart.value.validate(webshopManager.webshop);
        errors.errorBox = null;
    } catch (e) {
        reportBrowserException('browser.webshop.cart_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    }
    checkoutManager.saveCart();

    try {
        await checkoutManager.validateCodes();
    } catch (e) {
        reportBrowserException('browser.webshop.cart_view', e);
        console.error(e);
    }
}

function activated() {
    errors.errorBox = null;
    check().catch(reportCaughtException('browser.webshop.cart_view'));
}

activated();
</script>
