<template>
    <div class="cart-preview container" data-testid="cart-preview">
        <h2 class="larger">
            {{ title }}
        </h2>

        <STList>
            <CartItemRow v-for="cartItem of groupedCheckout.cart.items" :key="cartItem.id" :cart-item="cartItem" :cart="groupedCheckout.cart" :webshop="webshop" :editable="false" :admin="false" />
        </STList>

        <template v-if="withDiscountCodes">
            <p v-for="code of checkout.discountCodes.filter(c => !c.onlyUnlocks)" :key="code.id" class="discount-box icon label">
                <span>{{ $t('%1MX') }} <span class="style-discount-code">{{ code.code }}</span></span>

                <button class="button icon trash" type="button" :aria-label="$t('%aLf')" @click="checkoutManager.removeCode(code)" />
            </p>

            <AddDiscountCodeBox v-if="webshop.meta.allowDiscountCodeEntry" :apply-code="code => applyEnteredCode(checkoutManager, code)" />
        </template>

        <PriceBreakdownBox v-if="checkout.totalPrice || !webshop.isAllFree" :price-breakdown="checkout.priceBreakown" />

        <template v-if="withCustomer">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('%ZlW') }}
            </STTitle>
            <STDefinitionList data-testid="cart-preview-customer">
                <STDefinitionListItem :label="$t('%1Os')" :value="customer.name" />
                <STDefinitionListItem :label="$t('%1FK')" :value="customer.email" copyable />
                <STDefinitionListItem :label="$t('%2k')" :value="customer.phone" copyable />
            </STDefinitionList>
        </template>
    </div>
</template>

<script lang="ts" setup>
import STList from '@stamhoofd/components/layout/STList.vue';
import AddDiscountCodeBox from '@stamhoofd/components/views/AddDiscountCodeBox.vue';
import CartItemRow from '@stamhoofd/components/views/CartItemRow.vue';
import PriceBreakdownBox from '@stamhoofd/components/views/PriceBreakdownBox.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed } from 'vue';
import { useCheckoutManager } from '../../composables/useCheckoutManager';
import { useWebshopManager } from '../../composables/useWebshopManager';
import { applyEnteredCode } from './applyEnteredCode';
import type { CartKind } from './useCartKind';
import { useCartKind } from './useCartKind';

withDefaults(defineProps<{
    /**
     * Also show the contact details of the customer, once they are filled in
     */
    withCustomer?: boolean;
    /**
     * Show the applied discount codes, and a box to enter one when the webshop allows it
     */
    withDiscountCodes?: boolean;
}>(), {
    withCustomer: false,
    withDiscountCodes: false,
});

const checkoutManager = useCheckoutManager();
const webshopManager = useWebshopManager();
const checkout = computed(() => checkoutManager.checkout);
const customer = computed(() => checkoutManager.checkout.customer);
const webshop = computed(() => webshopManager.webshop);
// Like the order: the units of the bulk order mode with the same choices are shown as one item
const groupedCheckout = computed(() => checkout.value.withGroupedItems(webshop.value));

const cartKind = useCartKind();

// Follows the naming of the order view (OrderView.vue)
const title = computed(() => {
    const texts: Record<CartKind, string> = {
        donation: $t('%eP'),
        ticket: $t('%YC'),
        tickets: $t('%YD'),
        registration: $t('%ZkZ'),
        registrations: $t('%a0E'),
        order: $t('%Y6'),
    };
    return texts[cartKind.value];
});
</script>
