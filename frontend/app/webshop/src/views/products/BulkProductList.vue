<template>
    <div class="bulk-product-list">
        <div v-for="(group, groupIndex) of groups" :key="group.id" class="container">
            <hr v-if="groupIndex > 0">
            <h2 v-if="group.name" class="larger">
                {{ group.name }}
            </h2>
            <p v-if="group.description" class="style-description-small pre-wrap" v-text="group.description" />

            <div class="boxed">
                <STList>
                    <STListItem v-for="product of group.products" :key="product.id" data-testid="bulk-product-row" :class="{ 'amount-focused': getPrices(product).length === 1 && focusedAmountKey === amountKey(product, getPrices(product)[0]) }" :selectable="isCheckboxRow(product) && canSelectProduct(product, getPrices(product)[0])" :element-name="isCheckboxRow(product) ? 'label' : 'article'" :for="isCheckboxRow(product) ? checkboxId(group, product) : undefined">
                        <h3 class="style-title-list bolder">
                            {{ product.name }}
                            <button v-if="!product.description.isEmpty || product.images.length > 0" class="button icon info-circle gray inline" type="button" :aria-label="$t('%rv')" data-testid="bulk-product-info" @click.stop.prevent="showProductInfo(product)" />
                        </h3>
                        <p v-if="getProductListDetails(product, getPriceText(product))" class="style-description-small">
                            {{ getProductListDetails(product, getPriceText(product)) }}
                        </p>
                        <p v-else-if="!product.description.isEmpty" class="style-description-small pre-wrap style-limit-lines" v-text="getProductShortDescription(product)" />

                        <div v-if="getStockTag(product)" class="tags-without-background">
                            <p class="style-tag small" :class="getStockTag(product)!.style">
                                <span v-if="getStockTag(product)!.style === 'warn'" class="icon lightning text-size" />
                                <span>{{ getStockTag(product)!.text }}</span>
                            </p>
                        </div>

                        <div v-if="getPrices(product).length > 1" class="stacked-box">
                            <STList>
                                <STListItem v-for="price of getPrices(product)" :key="price.id" class="no-border" :class="{ 'amount-focused': focusedAmountKey === amountKey(product, price) }" :selectable="!webshop.allowsMultiple(product) && canSelectProduct(product, price)" :element-name="!webshop.allowsMultiple(product) ? 'label' : 'article'">
                                    <template v-if="!webshop.allowsMultiple(product)" #left>
                                        <Radio :model-value="getSelectedPriceId(product)" :value="price.id" :name="product.id + '-price'" :disabled="!canSelectProduct(product, price)" @update:model-value="selectPrice(product, price)" />
                                    </template>
                                    <h4 class="style-title-list">
                                        {{ price.name || $t('%CL') }}
                                    </h4>
                                    <p class="style-description-small">
                                        {{ formatPriceName(price) }}
                                    </p>
                                    <PriceInputBox v-if="price.allowCustomPrice && getAmount(product, price) > 0" :model-value="getCustomPrice(product, price)" class="max custom-price-box" :min="ProductPrice.customPriceMinimum" :max="ProductPrice.customPriceMaximum" :validator="null" data-testid="custom-price-input" @update:model-value="setCustomPrice(product, price, $event)" />
                                    <template v-if="webshop.allowsMultiple(product)" #right>
                                        <input class="amount-input" type="text" inputmode="numeric" :value="getAmountText(product, price)" placeholder="0" :aria-label="$t('%aMv', { product: product.name + ' ' + (price.name || $t('%CL')) })" data-testid="bulk-amount" @focus="focusedAmountKey = amountKey(product, price)" @blur="onAmountBlur" @input="typedAmount = ($event.target as HTMLInputElement).value" @change="onAmountInput(product, price, $event)" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
                                        <StepperInput :model-value="getAmount(product, price)" :min="0" :max="getMaximum(product, price)" data-testid="bulk-stepper" @update:model-value="setAmount(product, price, $event)" />
                                    </template>
                                </STListItem>
                            </STList>
                        </div>

                        <PriceInputBox v-else-if="getPrices(product)[0]?.allowCustomPrice && getAmount(product, getPrices(product)[0]) > 0" :model-value="getCustomPrice(product, getPrices(product)[0])" class="max custom-price-box" :min="ProductPrice.customPriceMinimum" :max="ProductPrice.customPriceMaximum" :validator="null" data-testid="custom-price-input" @update:model-value="setCustomPrice(product, getPrices(product)[0], $event)" />

                        <template v-if="getPrices(product).length === 1" #right>
                            <input v-if="webshop.allowsMultiple(product)" class="amount-input" type="text" inputmode="numeric" :value="getAmountText(product, getPrices(product)[0])" placeholder="0" :aria-label="$t('%aMv', { product: product.name })" data-testid="bulk-amount" @focus="focusedAmountKey = amountKey(product, getPrices(product)[0])" @blur="onAmountBlur" @input="typedAmount = ($event.target as HTMLInputElement).value" @change="onAmountInput(product, getPrices(product)[0], $event)" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
                            <StepperInput v-if="webshop.allowsMultiple(product)" :model-value="getAmount(product, getPrices(product)[0])" :min="0" :max="getMaximum(product, getPrices(product)[0])" data-testid="bulk-stepper" @update:model-value="setAmount(product, getPrices(product)[0], $event)" />
                            <STCheckbox v-else :id="checkboxId(group, product)" :model-value="getAmount(product, getPrices(product)[0]) > 0" :disabled="!canSelectProduct(product, getPrices(product)[0])" data-testid="bulk-checkbox" @update:model-value="setAmount(product, getPrices(product)[0], $event ? 1 : 0)" />
                        </template>
                        <template v-else-if="!webshop.allowsMultiple(product) && getSelectedPriceId(product)" #right>
                            <button class="button icon trash gray" type="button" :aria-label="$t('%aOk')" data-testid="bulk-clear-product" @click="clearProduct(product)" />
                        </template>

                        <template v-if="getErrors(product).length > 0" #footer>
                            <!-- In separate blocks, because the footer can't space message boxes that are next to each other -->
                            <div v-for="error of getErrors(product)" :key="error">
                                <STMessageBox variant="error" size="small">
                                    {{ error }}
                                </STMessageBox>
                            </div>
                        </template>
                    </STListItem>
                </STList>
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import PriceInputBox from '@stamhoofd/components/inputs/PriceInputBox.vue';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import StepperInput from '@stamhoofd/components/inputs/StepperInput.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { getProductShortDescription } from '@stamhoofd/components/helpers/productShortDescription.ts';
import { getProductStockTag } from '@stamhoofd/components/views/productStockTag.ts';
import type { Product } from '@stamhoofd/structures';
import { Cart, CartItem, CartStockHelper, ProductPrice } from '@stamhoofd/structures';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckbox from '@stamhoofd/ui/inputs/STCheckbox.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, onMounted, ref, toRaw, useId } from 'vue';

import { useCheckoutManager } from '../../composables/useCheckoutManager';
import { useWebshopManager } from '../../composables/useWebshopManager';
import type { ProductListGroup } from './productList';
import { canOrderProduct, getProductListDetails, getProductListGroups, useShowProductInfo } from './productList';
import { getVisibleProducts } from './visibleProducts';

const props = defineProps<{
    // Above products without a category (empty: no title)
    title?: string;
}>();

const webshopManager = useWebshopManager();
const checkoutManager = useCheckoutManager();
// Not reactive itself, because it is always replaced: tracking every property makes long lists slow
const webshop = computed(() => toRaw(webshopManager.webshop));
const cart = computed(() => checkoutManager.cart);

const visibleProducts = computed(() => getVisibleProducts(webshop.value));
const groups = computed(() => getProductListGroups(webshop.value, { title: props.title }));

function getPrices(product: Product) {
    return product.filteredPrices({ admin: false });
}

/**
 * Only a single fixed price: several prices are listed below the product, and a custom price is entered below it
 */
function getPriceText(product: Product) {
    const prices = getPrices(product);
    return prices.length === 1 && !prices[0].allowCustomPrice && prices[0].price > 0 ? Formatter.price(prices[0].price) : '';
}

/**
 * Non-multiple product with one price: the whole row toggles the checkbox
 */
function isCheckboxProduct(product: Product) {
    return !webshop.value.allowsMultiple(product) && getPrices(product).length === 1;
}

/**
 * The row itself is the label of the checkbox, unless a price input can appear in it (a label may only wrap one control)
 */
function isCheckboxRow(product: Product) {
    return isCheckboxProduct(product) && !getPrices(product)[0].allowCustomPrice;
}

const listId = useId();

/**
 * The row needs this id in its `for`: without it, the label belongs to its first control, which can be the info button.
 * Includes the group, because a product can be in several categories.
 */
function checkboxId(group: ProductListGroup, product: Product) {
    return `${listId}-${group.id}-${product.id}`;
}

function formatPriceName(price: ProductPrice) {
    if (price.allowCustomPrice) {
        return $t('%Zyy');
    }
    return Formatter.price(price.price);
}

function getItems(product: Product, price: ProductPrice) {
    return cart.value.items.filter(i => i.product.id === product.id && i.productPrice.id === price.id);
}

function getAmount(product: Product, price: ProductPrice) {
    return getItems(product, price).length;
}

function getSelectedPriceId(product: Product) {
    return cart.value.items.find(i => i.product.id === product.id)?.productPrice.id ?? '';
}

// Once per change: every row uses its tag a few times
const stockTags = computed(() => new Map(visibleProducts.value.map(product => [product.id, getProductStockTag({ product, webshop: webshop.value, cart: cart.value, admin: false, editExisting: false })])));

function getStockTag(product: Product) {
    return stockTags.value.get(product.id) ?? null;
}

function getErrors(product: Product) {
    return Formatter.uniqueArray(cart.value.items.filter(i => i.product.id === product.id && i.cartError).map(i => i.cartError!.getHuman()));
}

/**
 * How many units of this price can be in the cart, given the other items
 */
function getMaximum(product: Product, price: ProductPrice): number | null {
    if (!canOrderProduct(product)) {
        return 0;
    }
    const otherItems = cart.value.items.filter(i => !(i.product.id === product.id && i.productPrice.id === price.id));
    const otherCart = Cart.create({ items: otherItems });
    const probe = CartItem.create({ product, productPrice: price, amount: 1 });
    const remaining = probe.getMaximumRemaining(null, otherCart, webshop.value, false);
    const orderMaximum = CartStockHelper.getOrderMaximum({ product, cart: otherCart, webshop: webshop.value, admin: false });
    if (orderMaximum?.remaining !== null && orderMaximum?.remaining !== undefined) {
        return remaining === null ? orderMaximum.remaining : Math.min(remaining, orderMaximum.remaining);
    }
    return remaining;
}

/**
 * Whether a non-multiple product can be selected or changed: an already selected product always can
 */
function canSelectProduct(product: Product, price: ProductPrice) {
    return canOrderProduct(product) && (!!getSelectedPriceId(product) || getMaximum(product, price) !== 0);
}

const showProductInfo = useShowProductInfo();

const focusedAmountKey = ref<string | null>(null);
const typedAmount = ref<string | null>(null);

function onAmountBlur() {
    focusedAmountKey.value = null;
    typedAmount.value = null;
}

function amountKey(product: Product, price: ProductPrice) {
    return product.id + '-' + price.id;
}

/**
 * Typed amount: digits only, clamped to what can still be ordered. The field is re-synced because Vue
 * only rewrites the DOM value when the amount actually changed.
 */
function onAmountInput(product: Product, price: ProductPrice, event: Event) {
    const input = event.target as HTMLInputElement;
    const parsed = parseInt(input.value.replace(/\D/g, ''), 10);
    let amount = isNaN(parsed) ? 0 : parsed;
    const max = getMaximum(product, price);
    if (max !== null && amount > max) {
        amount = max;
        Toast.warning($t('%zD')).show();
    }
    typedAmount.value = null;
    setAmount(product, price, amount);
    input.value = amount ? amount.toString() : '';
}

function createItem(product: Product, price: ProductPrice) {
    // Clone: a custom price is stored on the cart item, never on the webshop. New units reuse the price the visitor already entered.
    const existing = getItems(product, price)[0];
    return CartItem.create({ product, productPrice: existing ? existing.productPrice.clone() : price.clone(), amount: 1 });
}

function getAmountText(product: Product, price: ProductPrice) {
    // Keep what is being typed when the list updates, e.g. because the earlier orders of the customer are loaded
    if (typedAmount.value !== null && focusedAmountKey.value === amountKey(product, price)) {
        return typedAmount.value;
    }
    return getAmount(product, price) || '';
}

function setAmount(product: Product, price: ProductPrice, amount: number) {
    const items = getItems(product, price);
    if (amount > items.length) {
        for (let i = items.length; i < amount; i++) {
            cart.value.addItem(createItem(product, price), false);
        }
    } else if (amount < items.length) {
        const remove = new Set(items.slice(amount).map(i => i.id));
        cart.value.items = cart.value.items.filter(i => !remove.has(i.id));
    }
    checkoutManager.saveCart();
}

function selectPrice(product: Product, price: ProductPrice) {
    // Non-multiple product: at most one unit in the cart
    cart.value.items = cart.value.items.filter(i => i.product.id !== product.id);
    cart.value.addItem(createItem(product, price), false);
    checkoutManager.saveCart();
}

function clearProduct(product: Product) {
    cart.value.items = cart.value.items.filter(i => i.product.id !== product.id);
    checkoutManager.saveCart();
}

function getCustomPrice(product: Product, price: ProductPrice) {
    return getItems(product, price)[0]?.productPrice.price ?? price.price;
}

function setCustomPrice(product: Product, price: ProductPrice, value: number | null) {
    if (value === null) {
        return;
    }
    for (const item of getItems(product, price)) {
        item.productPrice.price = value;
    }
    checkoutManager.saveCart();
}

onMounted(() => {
    // One product with one price: preselect a unit so the visitor can continue right away
    if (cart.value.items.length > 0 || visibleProducts.value.length !== 1) {
        return;
    }
    const product = visibleProducts.value[0];
    const prices = getPrices(product);
    if (prices.length !== 1 || prices[0].allowCustomPrice || !canOrderProduct(product)) {
        return;
    }
    const max = getMaximum(product, prices[0]);
    if (max !== null && max < 1) {
        return;
    }
    setAmount(product, prices[0], 1);
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;
@use "./product-list.mixin.scss" as *;

.bulk-product-list {
    @include product-list;

    .stacked-box {
        padding-left: 10px;
        padding-top: 10px;
        padding-bottom: 10px;
        --st-list-padding: 5px;
    }

    .custom-price-box {
        padding-top: 10px;
    }

    .amount-input {
        @extend %style-amount;
        border: 0;
        background: none;
        outline: none;
        padding: 0;
        margin-right: 15px;
        width: 40px;
        text-align: right;
        font-family: inherit;

        &::placeholder {
            color: $color-gray-4;
        }
    }

    // Same layer as the hover state of a selectable row, while the amount field has focus
    .st-list-item.amount-focused {
        &::after {
            content: '';
            position: absolute;
            top: -1px;
            left: calc(-1 * var(--added-st-horizontal-padding, 0px));
            right: calc(-1 * var(--added-st-horizontal-padding, 0px));
            bottom: 1px;
            background: var(--color-current-background-shade, #{$color-background-shade});
            z-index: -3;
            pointer-events: none;
            border-radius: min($border-radius, var(--added-st-horizontal-padding, 0px));
        }
    }
}
</style>
