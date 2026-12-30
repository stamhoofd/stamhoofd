<template>
    <form :class="embedded ? 'cart-item-view embedded' : 'st-view cart-item-view'" data-testid="cart-item-view" @submit.prevent="addToCart">
        <STNavigationBar v-if="!embedded" :title="cartItem.product.name">
            <template #left>
                <p v-if="(!webshop.isAllFree || pricedItem.getPriceWithDiscounts()) && !cartItem.productPrice.allowCustomPrice">
                    <span v-if="formattedPriceWithDiscount" class="style-tag discount">{{ formattedPriceWithDiscount }}</span>
                    <span v-else class="style-tag">{{ formattedPriceWithoutDiscount }}</span>
                </p>
            </template>
        </STNavigationBar>
        <component :is="embedded ? 'div' : 'main'" ref="content" :class="{ container: embedded, small: true }">
            <!-- Embedded on the page of the webshop, which already has a title (often the same as the product) -->
            <h1 v-if="!embedded">
                {{ cartItem.product.name }}
            </h1>
            <h2 v-else-if="title" class="larger">
                {{ title }}
            </h2>

            <ImageGallery :images="images" />
            <ProductDescription v-if="!cartItem.product.description.isEmpty" ref="description" class="description" :description="cartItem.product.description" :max-height="descriptionLimit" @expand="expandDescription" />

            <p v-if="oldItem && oldItem.cartError" class="error-box small">
                {{ oldItem.cartError.getHuman() }}
            </p>

            <p v-if="!cartItem.product.isEnabled" class="info-box">
                {{ cartItem.product.isEnabledTextLong }}
            </p>

            <p v-else-if="cartItem.product.isSoldOut" class="warning-box">
                {{ $t('%k1') }}
            </p>

            <p v-else-if="areSeatsSoldOut" class="warning-box">
                {{ $t('%k2') }}
            </p>

            <p v-else-if="!canOrder" class="warning-box">
                {{ incompatibilityText ?? $t('%k3') }}
            </p>

            <p v-else-if="cartItem.product.closesSoonText" class="info-box">
                {{ cartItem.product.closesSoonText }}
            </p>

            <p v-if="remainingReduced > 0" class="info-box">
                {{ $t('%k4', {amount: cartItem.productPrice.discountAmount.toString(), price: formatPrice(discountPrice) }) }}
            </p>

            <STErrorsDefault :error-box="errors.errorBox" />

            <STDefinitionList v-if="(cartItem.product.type === 'Ticket' || cartItem.product.type === 'Voucher') && (cartItem.product.location || cartItem.product.dateRange)" :aria-label="$t('%YI')">
                <STDefinitionListItem v-if="cartItem.product.dateRange" :label="$t('%ag')" :value="formatDateRange(cartItem.product.dateRange)" />
                <STDefinitionListItem v-if="cartItem.product.location" :label="$t('%8a')" :value="cartItem.product.location.name || cartItem.product.location.address?.toString()" :description="cartItem.product.location.name ? cartItem.product.location.address?.toString() : null" />
            </STDefinitionList>

            <div v-if="cartItem.product.filteredPrices({admin}).length > 1" class="container">
                <hr>
                <STList>
                    <STListItem v-for="price in cartItem.product.filteredPrices({admin})" :key="price.id" class="no-border right-price" :selectable="canSelectPrice(price)" :disabled="!canSelectPrice(price)" element-name="label">
                        <template #left>
                            <Radio v-model="selectedPrice" :value="price" :name="cartItem.product.id+'price'" :disabled="!canSelectPrice(price)" />
                        </template>
                        <h4 class="style-title-list">
                            {{ price.name || $t('%CL') }}
                        </h4>

                        <STSecondaryText
                            v-if="price.discountPrice && !price.uitpasBaseProductPriceId"
                            :label="price.discountAmount === 1
                                ? $t('%ZkK', { price: formatPrice(price.discountPrice), amount: price.discountAmount.toString() })
                                : $t('%Zkc', { price: formatPrice(price.discountPrice), amount: price.discountAmount.toString() })"
                        />

                        <p v-if="getPriceStockText(price)" class="style-description-small">
                            {{ getPriceStockText(price) }}
                        </p>

                        <template v-if="!price.allowCustomPrice" #right>
                            {{ formatPrice(price.price) }}
                        </template>
                    </STListItem>
                </STList>
            </div>

            <template v-if="cartItem.productPrice.allowCustomPrice">
                <hr>
                <h2>{{ cartItem.productPrice.name || $t('%Zkv') }}</h2>
                <PriceInputBox v-model="cartItem.productPrice.price" class="max" data-testid="custom-price-input" :validator="errors.validator" :min="ProductPrice.customPriceMinimum" :max="ProductPrice.customPriceMaximum" />
            </template>

            <OptionMenuBox v-for="optionMenu in cartItem.product.optionMenus" :key="optionMenu.id" :error-box="errors.errorBox" :cart-item="cartItem" :option-menu="optionMenu" :cart="cart" :old-item="oldItem" :admin="admin" :webshop="webshop" />

            <FieldBox v-for="field in cartItem.product.customFields" :key="field.id" :field="field" :answers="cartItem.fieldAnswers" :error-box="errors.errorBox" />

            <template v-if="cartItem.product.enableCustomer && cartItem.customer">
                <hr>
                <h2>{{ $t('%a04') }}</h2>
                <CustomerInputs :customer="cartItem.customer" :settings="cartItem.product.resolvedCustomerSettings" :name-title="$t('%1Os')" :enable-autocomplete="false" :error-box="errors.errorBox" :validator="errors.validator" />
                <FillRecordCategoryBox v-if="customerRecordCategory" :category="customerRecordCategory" :value="cartItem" :validator="errors.validator" :force-mark-reviewed="true" :hide-title="true" :parent-error-box="errors.errorBox" @patch="patchRecordAnswers" />
            </template>

            <template v-if="canOrder && canSelectAmount">
                <hr>
                <h2>{{ $t('%M4') }}</h2>

                <STInputBox class="max">
                    <NumberInput v-model="cartItem.amount" :suffix="suffix" :suffix-singular="suffixSingular" :max="maximumRemaining" :min="1" :stepper="true" data-testid="amount-number-input" />
                </STInputBox>

                <p v-if="stockText" class="style-description-small" v-text="stockText" />
            </template>

            <template v-if="canOrder && props.cartItem.productPrice.uitpasBaseProductPriceId !== null">
                <hr>
                <h2>{{ cartItem.amount < 2 ? $t('%wF') : $t('%1B4') }}</h2>
                <div v-for="(value, index) in uitpasNumbers" :key="index">
                    <UitpasNumberInput
                        :model-value="uitpasNumbers[index].uitpasNumber"
                        :placeholder="index === 0 ? $t('%aNE') : $t('%aSr', { number: (index + 1).toString() })"
                        :class="'max uitpas-number-input'"
                        :validator="errors.validator"
                        :required="true"
                        :error-fields="'uitpasNumbers.' + index"
                        :error-box="errors.errorBox"
                        @update:model-value="cartItem.setUitpasNumber(index, $event)"
                    />

                    <STSecondaryText
                        v-if="(cartItem.getUitpasBaseTariff(index) ?? cartItem.productPrice.price) !== cartItem.productPrice.price"
                        :label="$t('%1DT', {
                            specificPrice: formatPrice(cartItem.getUitpasBaseTariff(index)!),
                            generalPrice: formatPrice(cartItem.productPrice.price),
                        })"
                        data-testid="uitpas-tariff-difference"
                    />
                </div>
            </template>

            <div v-if="!cartEnabled && buttonPrice === null && (pricedCheckout.priceBreakown.length > 1 || pricedCheckout.totalPrice > 0)" class="pricing-box max">
                <PriceBreakdownBox :price-breakdown="pricedCheckout.priceBreakown" />
            </div>

            <div v-if="canOrder && !stickySaveButton" class="style-button-bar">
                <LoadingButton :loading="loading" class="max">
                    <button ref="orderButton" class="button primary full" type="submit" data-testid="save-button">
                        <span v-if="saveButton.iconLeft" :class="'icon ' + saveButton.iconLeft" />
                        <span>{{ saveButton.text }}</span>
                        <span v-if="buttonPrice" class="button-total">{{ formatPrice(buttonPrice) }}</span>
                        <span v-if="saveButton.iconRight" :class="'icon ' + saveButton.iconRight" />
                    </button>
                </LoadingButton>
            </div>

            <!-- Embedded: the page around the form has its own hint -->
            <OrderHint v-if="canOrder && !stickySaveButton && !embedded" :text="saveButton.text" :target="orderButton" :whole-target="true" :get-form-start="getFormStart" />
        </component>

        <STToolbar v-if="canOrder && stickySaveButton">
            <template #right>
                <LoadingButton :loading="loading">
                    <button class="button primary" type="submit" data-testid="save-button">
                        <span v-if="saveButton.iconLeft" :class="'icon ' + saveButton.iconLeft" />
                        <span>{{ saveButton.text }}</span>
                        <span v-if="buttonPrice" class="button-total">{{ formatPrice(buttonPrice) }}</span>
                        <span v-if="saveButton.iconRight" :class="'icon ' + saveButton.iconRight" />
                    </button>
                </LoadingButton>
            </template>
        </STToolbar>
    </form>
</template>

<script lang="ts" setup>
import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useCanDismiss, useDismiss, usePresent, useShow } from '@stamhoofd/browser-navigation';
import type { CartItem, Checkout, PatchAnswers, ProductDateRange, Webshop } from '@stamhoofd/structures';
import { CartStockHelper, Customer, ProductPrice, ProductType, UitpasNumberAndPrice, Version } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { useContext } from '#hooks/useContext.ts';
import { patchObject } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { Ref } from 'vue';
import { computed, onActivated, onDeactivated, onMounted, ref, useTemplateRef, watch } from 'vue';
import { ErrorBox } from '../errors/ErrorBox';
import { getCartItemButtonPrice, priceCartItem } from '../helpers/priceCartItem';
import { getOrderButtonText } from '../helpers/webshopWording';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import { useErrors } from '../errors/useErrors';
import NumberInput from '../inputs/NumberInput.vue';
import Radio from '../inputs/Radio.vue';
import UitpasNumberInput from '../inputs/UitpasNumberInput.vue';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import STToolbar from '../navigation/STToolbar.vue';
import { CenteredMessage } from '../overlays/CenteredMessage';

import PriceInputBox from '#inputs/PriceInputBox.vue';
import FieldBox from './FieldBox.vue';
import OptionMenuBox from './OptionMenuBox.vue';
import OrderHint from './OrderHint.vue';
import PriceBreakdownBox from './PriceBreakdownBox.vue';
import ProductDescription from './ProductDescription.vue';
import ImageGallery from '#images/ImageGallery.vue';
import FillRecordCategoryBox from '#records/components/FillRecordCategoryBox.vue';
import CustomerInputs from './CustomerInputs.vue';
import { useDescriptionLimit } from './useDescriptionLimit';
import { validateUitpasNumbers } from './validateUitpasNumbers';

const props = withDefaults(defineProps<{
    admin?: boolean;
    cartItem: CartItem;
    webshop: Webshop;
    checkout: Checkout;
    saveHandler: (newItem: CartItem, oldItem: CartItem | null,
        component: { dismiss: ReturnType<typeof useDismiss>; canDismiss: boolean }) => void;
    oldItem?: CartItem | null;
    /**
     * Shown as an example in the dashboard: nothing is saved, so closing never asks for confirmation
     */
    isPreview?: boolean;
    /**
     * Rendered inside another view (e.g. the webshop page): no navigation bar, no product name and the save button at
     * the end of the form instead of in a toolbar
     */
    embedded?: boolean;
    /**
     * Embedded only: a title above the form, e.g. when the form is in a column next to the content of the page
     */
    title?: string;
    /**
     * Live editing: every change is passed to this handler right away (e.g. to store the cart), so nothing is lost
     * when the page reloads and closing never asks to discard changes.
     * Pass the item that is in the cart as both `cartItem` and `oldItem`, so it is edited in place.
     */
    liveSaveHandler?: ((item: CartItem) => void) | null;
    /**
     * The visitor already continued from this form before, e.g. when a later checkout step is restored after a reload.
     * Going back to this view from a later step is detected by the view itself.
     */
    completedBefore?: boolean;
}>(), {
    admin: false,
    oldItem: null,
    isPreview: false,
    embedded: false,
    title: '',
    liveSaveHandler: null,
    completedBefore: false,
});

const present = usePresent();
const show = useShow();
const dismiss = useDismiss();
const canDismiss = useCanDismiss();
const pricedItem = ref(props.cartItem) as Ref<CartItem>;
const pricedCheckout = ref(props.checkout) as Ref<Checkout>;
const errors = useErrors();
const owner = useRequestOwner();

const willNeedSeats = computed(() => withSeats.value);
const cart = computed(() => props.checkout.cart);

// Match on id: the cart item price can differ from the product price when allowCustomPrice is enabled
const selectedPrice = computed({
    get: () => props.cartItem.product.filteredPrices({ admin: props.admin }).find(p => p.id === props.cartItem.productPrice.id) ?? props.cartItem.productPrice,
    set: (price: ProductPrice) => {
        if (props.cartItem.productPrice.id === price.id) {
            return;
        }
        // Clone: the cart item owns its own instance, so a custom price never mutates the webshop structure
        props.cartItem.productPrice = price.clone();
        for (const uitpasNumber of uitpasNumbers.value) {
            // Calculated for the previous price
            uitpasNumber.price = price.price;
            uitpasNumber.regularPrice = null;
            uitpasNumber.uitpasTariffId = null;
        }
    },
});

onMounted(() => {
    onChangeItem();
    handleNewAmount(props.cartItem.amount);
    // Snapshot after the setup above: handleNewAmount pads uitpasNumbers and the customer watcher creates an empty customer
    originalEncodedItem = encodeItem(props.cartItem);
});

let originalEncodedItem = '';

function encodeItem(item: CartItem) {
    return JSON.stringify(item.encode({ version: Version }));
}

// External changes should trigger a price update
watch(() => props.checkout, () => {
    onChangeItem();
});

watch(() => props.cartItem, () => {
    onChangeItem();
    liveSave();
}, { deep: true });

let lastLiveSavedItem = '';

function liveSave() {
    if (!props.liveSaveHandler) {
        return;
    }
    // Saving recalculates the prices of the item in the cart, which triggers the watcher again: only save real changes
    if (encodeItem(props.cartItem) === lastLiveSavedItem) {
        return;
    }
    props.liveSaveHandler(props.cartItem);
    lastLiveSavedItem = encodeItem(props.cartItem);
}

function onChangeItem() {
    // Update the cart price on changes
    const priced = priceCartItem(props);
    pricedCheckout.value = priced.checkout;
    pricedItem.value = priced.item;
}

const formattedPriceWithDiscount = computed(() => pricedItem.value.getFormattedPriceWithDiscount());
const formattedPriceWithoutDiscount = computed(() => pricedItem.value.getFormattedPriceWithoutDiscount());

/**
 * An administrator can edit an order with a pass that expired after ordering. Saving the order checks this as well.
 */
function hasCheckedUitpasNumbers() {
    const { admin, cartItem, oldItem } = props;
    return admin && !cartItem.product.uitpasEvent && oldItem !== null && oldItem.product.id === cartItem.product.id
        && cartItem.uitpasNumbers.every(({ uitpasNumber }) => oldItem.uitpasNumbers.some(old => old.uitpasNumber === uitpasNumber));
}

async function validate() {
    try {
        const clonedCart = cart.value.clone();

        if (!cartEnabled.value) {
            clonedCart.clear();
        } else if (props.oldItem) {
            clonedCart.removeItem(props.oldItem);
        }

        props.cartItem.validate(props.webshop, clonedCart, {
            refresh: true,
            admin: props.admin,
            validateSeats: false,
        });

        if (props.cartItem.productPrice.uitpasBaseProductPriceId !== null && !hasCheckedUitpasNumbers()) {
            if (!await validateUitpasNumbers(props.cartItem, context.value.optionalAuthenticatedServer, owner, {
                // The price is only shown after choosing the seats
                confirmPriceChange: !willNeedSeats.value,
            })) {
                return false;
            }
        }
    } catch (e) {
        reportBrowserException('browser.components.cart_item_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
        return false;
    }
    errors.errorBox = null;
    return true;
}

const context = useContext();

const loading = ref(false);

async function addToCart() {
    console.log('Adding to cart', props.cartItem.product.name, 'with amount', props.cartItem.amount);
    if (loading.value) {
        return;
    }

    loading.value = true;

    // Inputs may throw their validation error instead of returning false
    try {
        if (!(await errors.validator.validate())) {
            loading.value = false;
            return;
        }
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
        loading.value = false;
        return;
    }

    if (!(await validate())) {
        loading.value = false;
        return;
    }

    if (willNeedSeats.value) {
        chooseSeats();
        loading.value = false;
        return;
    }

    try {
        props.saveHandler(props.cartItem, props.oldItem, {
            dismiss,
            canDismiss: canDismiss.value,
        });
    } catch (e) {
        reportBrowserException('browser.components.cart_item_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
        loading.value = false;
        return;
    }
    loading.value = false;
}

function chooseSeats() {
    const component = AsyncComponent(() => import('./ChooseSeatsView.vue'), {
        cartItem: props.cartItem,
        oldItem: props.oldItem,
        webshop: props.webshop,
        admin: props.admin,
        checkout: props.checkout,
        saveHandler: props.saveHandler,
    });

    if (!canDismiss.value) {
        present({
            components: [
                component,
            ],
            modalDisplayStyle: 'sheet',
        }).catch(reportCaughtException('browser.navigation.present'));
    } else {
        // Sheet
        show({
            components: [
                component,
            ],
        }).catch(reportCaughtException('browser.navigation.show'));
    }
}

// Set when the view is shown again, not when it is hidden: the button would move while the view animates out
const returned = ref(false);
let wasDeactivated = false;
onDeactivated(() => {
    wasDeactivated = true;
});
onActivated(() => {
    if (wasDeactivated) {
        returned.value = true;
    }
});

/**
 * The first time, the save button is below the form: when it is always visible, a visitor doesn't notice the choices below
 * a long description. It stays visible at the bottom when there is nothing to choose, or when the choices were already made:
 * after returning to this step, or when editing an item. With live editing, `oldItem` is also set for a new item.
 */
const stickySaveButton = computed(() => {
    if (props.embedded) {
        return false;
    }
    const isEditing = !!props.oldItem && !props.liveSaveHandler;
    return props.admin || !hasInputs.value || isEditing || props.completedBefore || returned.value;
});

const cartEnabled = computed(() => props.webshop.shouldEnableCart);

const saveButton = computed(() => {
    if (willNeedSeats.value) {
        return { iconLeft: null, text: $t('%k5'), iconRight: 'arrow-right' };
    }
    if (props.oldItem && cartEnabled.value) {
        return { iconLeft: 'basket', text: $t('%1Op'), iconRight: null };
    }
    if (cartEnabled.value) {
        return { iconLeft: 'basket', text: $t('%SN'), iconRight: null };
    }
    if (props.admin) {
        return { iconLeft: null, text: $t('%16p'), iconRight: 'arrow-right' };
    }
    // Without a cart, saving the item starts the order
    return { iconLeft: null, text: getOrderButtonText(props.webshop, pricedCheckout.value.totalPrice), iconRight: 'arrow-right' };
});
const buttonPrice = computed(() => {
    if (props.admin || willNeedSeats.value) {
        return null;
    }
    return getCartItemButtonPrice({ item: pricedItem.value, checkout: pricedCheckout.value, webshop: props.webshop });
});
const withSeats = computed(() => props.cartItem.product.seatingPlanId !== null);
const suffixSingular = computed(() => {
    if (props.cartItem.product.type === ProductType.Ticket) {
        return $t('%o');
    }
    return props.cartItem.product.type === ProductType.Person ? $t('%12P') : $t('%12Q');
});

const suffix = computed(() => {
    if (props.cartItem.product.type === ProductType.Ticket) {
        return $t('%m');
    }
    return props.cartItem.product.type === ProductType.Person ? $t('%12R') : $t('%12S');
});

const images = computed(() => props.cartItem.product.images);
const product = computed(() => props.cartItem.product);
const remainingReduced = computed(() => {
    if (props.cartItem.productPrice.discountPrice === null || props.cartItem.productPrice.uitpasBaseProductPriceId !== null) {
        return 0;
    }
    return props.cartItem.productPrice.discountAmount - count.value;
});
const discountPrice = computed(() => props.cartItem.productPrice.discountPrice ?? 0);
const count = computed(() => {
    return cart.value.items.reduce((prev, item) => {
        if (item.product.id !== product.value.id) {
            return prev;
        }
        return prev + Math.max(0, item.amount);
    }, 0) - Math.max(0, props.oldItem?.amount ?? 0);
});

const availableStock = computed(() => {
    return props.cartItem.getAvailableStock(props.oldItem, cart.value, props.webshop, props.admin);
});

const maximumRemaining = computed(() => props.cartItem.getMaximumRemaining(props.oldItem, cart.value, props.webshop, props.admin));
const maximumRemainingAcrossOptions = computed(() => {
    return CartStockHelper.getRemainingAcrossOptions({
        product: product.value,
        oldItem: props.oldItem,
        cart: cart.value,
        webshop: props.webshop,
        admin: props.admin,
        amount: props.cartItem.amount,
    }, { inMultipleCartItems: false });
});

const stockText = computed(() => {
    const maximumRemainingValue = maximumRemaining.value;
    return availableStock.value.filter(v => v.text !== null && (!v.remaining || !maximumRemainingValue || v.remaining <= maximumRemainingValue)).map(s => s.text)[0];
});

function getPriceStock(price: ProductPrice) {
    const priceStock = CartStockHelper.getPriceStock({ product: product.value, oldItem: props.oldItem, cart: cart.value, productPrice: price, webshop: props.webshop, admin: props.admin, amount: props.cartItem.amount });
    if (!priceStock) {
        return null;
    }

    if (priceStock.remaining !== null && maximumRemainingAcrossOptions.value !== null && priceStock.remaining > maximumRemainingAcrossOptions.value) {
        // Doesn't matter to show this
        return null;
    }
    return priceStock;
}

function getPriceStockText(price: ProductPrice) {
    // Don't show text if all options are sold out
    if (maximumRemainingAcrossOptions.value === 0) {
        return null;
    }

    return getPriceStock(price)?.shortText;
}

function canSelectPrice(price: ProductPrice) {
    if (maximumRemainingAcrossOptions.value === 0) {
        return false;
    }

    return getPriceStock(price)?.remaining !== 0;
}

function formatDateRange(dateRange: ProductDateRange) {
    return Formatter.capitalizeFirstLetter(dateRange.toString());
}

const areSeatsSoldOut = computed(() => {
    return CartStockHelper.getSeatsStock({ product: product.value, oldItem: props.oldItem, cart: cart.value, webshop: props.webshop, admin: props.admin, amount: props.cartItem.amount })?.stock === 0;
});

const incompatibilityText = computed(() => CartStockHelper.getIncompatibility({ product: product.value, oldItem: props.oldItem, cart: cart.value, webshop: props.webshop, admin: props.admin })?.text ?? null);

const canOrder = computed(() => {
    return (maximumRemaining.value === null || maximumRemaining.value > 0) && (product.value.isEnabled || props.admin);
    // return (props.admin || ((maximumRemaining.value === null || maximumRemaining.value > 0 || !!props.oldItem) && product.value.isEnabled)) && !this.areSeatsSoldOut
});

const canSelectAmount = computed(() => props.webshop.asksAmount(product.value, { admin: props.admin }) && !product.value.enableCustomer);

// The structure only stores a customer when the product asks for one
watch(() => product.value.enableCustomer, (enabled) => {
    if (enabled && !props.cartItem.customer) {
        props.cartItem.customer = Customer.create({});
    }
}, { immediate: true });

/**
 * Whether there is anything to choose or fill in below the description. Also add a new kind of input to
 * `productHasChoices` of the webshop, which tells the same about a product that is not in an item yet.
 */
const hasInputs = computed(() => {
    return product.value.filteredPrices({ admin: props.admin }).length > 1
        || props.cartItem.productPrice.allowCustomPrice
        || product.value.optionMenus.length > 0
        || product.value.customFields.length > 0
        || product.value.enableCustomer
        || (canOrder.value && (canSelectAmount.value || props.cartItem.productPrice.uitpasBaseProductPriceId !== null));
});

const content = useTemplateRef<HTMLElement>('content');
const description = useTemplateRef<InstanceType<typeof ProductDescription>>('description');
const { limit: descriptionLimit, expand: expandDescription } = useDescriptionLimit({
    description: computed(() => description.value?.visiblePart ?? null),
    content,
    hasForm: hasInputs,
    embedded: () => props.embedded,
});

/**
 * The line above the title of the first part of the form. Null when there is nothing to choose or fill in.
 */
function getFormStart(): HTMLElement | null {
    if (!content.value || !hasInputs.value) {
        return null;
    }
    const line = content.value.querySelector<HTMLElement>(':scope > hr, :scope > .container > hr');
    // Hidden when nothing precedes the form
    return line && line.getClientRects().length > 0 ? line : content.value;
}

const customerRecordCategory = computed(() => product.value.enableCustomer ? product.value.resolvedCustomerSettings.recordCategory : null);

function patchRecordAnswers(patch: PatchAnswers) {
    props.cartItem.recordAnswers = patchObject(props.cartItem.recordAnswers, patch);
}

// Kept here, so switching between prices doesn't clear typed numbers. The item only holds them for a UiTPAS price:
// live editing stores the item in the cart right away, and validating the cart rejects UiTPAS numbers on other prices.
const uitpasNumbers = ref(props.cartItem.uitpasNumbers);

watch([() => props.cartItem.productPrice.uitpasBaseProductPriceId, uitpasNumbers], ([uitpasBaseProductPriceId, numbers]) => {
    props.cartItem.uitpasNumbers = uitpasBaseProductPriceId ? numbers : [];
}, { immediate: true });

watch(() => props.cartItem.amount, handleNewAmount);

function handleNewAmount(newAmount: number) {
    if (newAmount > uitpasNumbers.value.length) {
        // add empty strings to the end
        for (let i = uitpasNumbers.value.length; i < newAmount; i++) {
            const u = UitpasNumberAndPrice.create({
                uitpasNumber: '',
                price: props.cartItem.productPrice.price,
            });
            uitpasNumbers.value.push(u);
        }
    } else if (newAmount === 0) {
        // clear all
        uitpasNumbers.value = [];
    } else if (newAmount < uitpasNumbers.value.length) {
        // start removing empty strings from the end
        let index = uitpasNumbers.value.length - 1;
        do {
            if (uitpasNumbers.value[index].uitpasNumber === '') {
                uitpasNumbers.value.splice(index, 1);
            }
            index--;
        } while (uitpasNumbers.value.length > newAmount && index >= 0);
        // if there are no more empty strings, remove the last ones
        uitpasNumbers.value.splice(newAmount);
    }
}

const shouldNavigateAway = async () => {
    if (props.isPreview || props.liveSaveHandler || encodeItem(props.cartItem) === originalEncodedItem) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('%A0'),
        confirmText: $t('%4X'),
    });
};

// The save button below the form, null when it is in the toolbar or when the product can't be ordered (e.g. sold out)
const orderButton = useTemplateRef<HTMLButtonElement>('orderButton');
const orderButtonText = computed(() => saveButton.value.text);

defineExpose({
    shouldNavigateAway,
    orderButton,
    orderButtonText,
    getFormStart,
});

</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.cart-item-view {
    .sheet & {
       --st-horizontal-padding: 25px;
    }

    .description {
        padding-top: 15px;
    }

    h1 + .description, h2 + .description {
        // Remove duplicate padding
        padding-top: 0;
    }

    .pricing-box {
        padding-top: 15px;
    }

    .button-total {
        opacity: 0.7;
        padding-left: 5px;
    }

    &:not(.embedded) > main {
        > .order-hint {
            // Sticky elements stay above the bottom padding of the scroll area (see main in st-view.scss): move the hint to the
            // bottom of the screen, behind an open keyboard
            bottom: calc(-1 * (var(--st-vertical-padding, 20px) + max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px), var(--bottom-padding, 0px))));
        }

        // The hint scrolls to this button: it ends up where the button of the hint was, not against the bottom of the screen
        > .style-button-bar button {
            scroll-margin-bottom: calc(15px + max(var(--st-safe-area-bottom, 0px), var(--bottom-padding, 0px)) - var(--order-hint-height, 0px));
        }
    }

    // The space that useDescriptionLimit keeps between the form and the bottom of the screen
    &.embedded > .container {
        scroll-margin-bottom: calc(15px + max(var(--st-safe-area-bottom, 0px), var(--bottom-padding, 0px)));
    }

    // The hint scrolls to the first line of the form (or the form itself): just below the navigation bar that lies over the
    // scroll area. The line itself is hidden behind the bar, its margin is the space above the title.
    > main, &.embedded > .container {
        &, > hr, > .container > hr {
            scroll-margin-top: calc(var(--st-navigation-bar-correction, 0px) - 2px);
        }
    }

    // Embedded without a title: no line above the first part of the form (e.g. the prices) when nothing precedes it
    &.embedded > .container > .st-errors-default:first-child + hr,
    &.embedded > .container > .st-errors-default:first-child + .container > hr:first-child {
        display: none;
    }
}

</style>
