<template>
    <!-- Scrolling the page or the column closes the toast after adding an item. Not with scroll events: closing a product also triggers one, when the scroll position of the page is restored -->
    <PreviewPanel v-model:wide="previewWide" class="modern-webshop" @wheel.passive="hideCartToast" @touchmove.passive="hideCartToast">
        <section class="st-view background modern-webshop-view">
            <!-- Gives the bar of the WebshopController (in the safe area) a background while scrolling -->
            <STNavigationBar :safe-area-only="true" />
            <main class="flex enable-grid">
                <figure v-if="webshop.meta.coverPhoto" class="webshop-banner">
                    <ImageComponent :image="webshop.meta.coverPhoto" :auto-height="true" class="style-cover-photo" />
                </figure>

                <div class="content">
                    <h1>{{ webshop.meta.title || webshop.meta.name }}</h1>

                    <template v-if="webshop.meta.crowdfunding">
                        <CrowdfundingBar :crowdfunding="webshop.meta.crowdfunding" />
                        <hr class="style-hr">
                    </template>

                    <template v-if="hasDescription">
                        <div v-if="webshop.meta.description.html" class="style-wysiwyg gray" v-rich-text-html="webshop.meta.description.html" />
                        <p v-else class="description" v-text="webshop.meta.description.text" />
                    </template>

                    <p v-if="showOpenAt" class="info-box">
                        {{ $t('%Xj') }} {{ webshop.meta.openAt ? formatDateTime(webshop.meta.openAt) : '?' }}
                    </p>
                    <p v-else-if="closed" class="info-box">
                        {{ $t('%Xk') }}
                    </p>
                    <p v-else-if="almostClosed" class="info-box">
                        {{ $t('%Xl') }} {{ webshop.meta.availableUntil ? formatTime(webshop.meta.availableUntil) : '?' }}
                    </p>
                    <p v-if="products.length === 0 && !checkingCodes" class="info-box">
                        {{ $t('%Xm') }}
                    </p>
                </div>

                <LoadingBox v-if="waitsForCodes" />
                <template v-if="!showPreview">
                    <CartItemView v-if="embeddedCartItem" ref="embeddedForm" :key="embeddedCartItem.id" :cart-item="embeddedCartItem" :old-item="embeddedCartItem" :checkout="checkout" :webshop="webshop" :save-handler="onAddEmbeddedItem" :live-save-handler="saveLiveCartItem" :embedded="true" />
                    <WebshopProducts v-else-if="canOrder" ref="productsPart" :webshop="webshop" :checkout="checkout" :products="products" :categories="categories" :save-handler="onAddItem" @click="hideCartToast" @open-single-product="openSingleProduct" @start-bulk-order="startBulkOrder" />
                    <WebshopCartButton v-if="showCartButton" :count="cartCount" @open="showCart().catch(reportCaughtException('browser.webshop.open_cart'))" />
                    <WebshopPlatformFooter />
                </template>
                <PreviewOutlet />
                <OrderHint v-if="showOrderHint" :text="orderHintText" :target="orderHintTarget" :whole-target="!!embeddedCartItem || !!orderButtonProduct" :get-form-start="getFormStart" />

                <!-- The platform footer is shown right below the ordering part instead -->
                <LegalFooter :organization="organization" :webshop="webshop" :hide-platform-footer="true" />
            </main>
        </section>

        <!-- Ordering happens next to the content (below it on small screens) -->
        <template v-if="showPreview" #preview>
            <!-- Only next to the content (wide) the ordering part gets a title: below the content it follows the title of the webshop -->
            <CartItemView v-if="embeddedCartItem" ref="embeddedForm" :key="embeddedCartItem.id" :cart-item="embeddedCartItem" :old-item="embeddedCartItem" :checkout="checkout" :webshop="webshop" :save-handler="onAddEmbeddedItem" :live-save-handler="saveLiveCartItem" :embedded="true" :title="previewWide ? (webshop.meta.orderTitle || embeddedCartItem.product.name) : ''" />
            <WebshopProducts v-else ref="productsPart" :webshop="webshop" :list-title="previewWide ? orderListTitle : ''" :checkout="checkout" :products="products" :categories="categories" :save-handler="onAddItem" @click="hideCartToast" @open-single-product="openSingleProduct" @start-bulk-order="startBulkOrder" />
            <WebshopCartButton v-if="showCartButton" :count="cartCount" @open="showCart().catch(reportCaughtException('browser.webshop.open_cart'))" />
            <WebshopPlatformFooter />
            <OrderHint v-if="showColumnOrderHint" :text="orderHintText" :target="orderHintTarget" :whole-target="true" :get-form-start="getFormStart" />
        </template>
    </PreviewPanel>
</template>

<script lang="ts" setup>
import { RichTextHtmlDirective as vRichTextHtml } from '@stamhoofd/components/directives/RichTextHtmlDirective.ts';
import { reportBrowserException, reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { isSimpleError, SimpleError } from '@stamhoofd/common-errors';
import type { useDismiss, usePopup } from '@stamhoofd/browser-navigation';
import { ComponentWithProperties, NavigationController, ReactiveUrl, useNavigationController, usePresent, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { injectCustomCode } from '@stamhoofd/components/helpers/injectCustomCode.ts';
import { MetaKey, useMetaInfo } from '@stamhoofd/components/helpers/useMetaInfo.ts';
import { getProductListTitle } from '@stamhoofd/components/helpers/webshopWording.ts';
import LoadingBox from '@stamhoofd/components/containers/LoadingBox.vue';
import PreviewOutlet from '@stamhoofd/components/layout/PreviewOutlet.vue';
import PreviewPanel from '@stamhoofd/components/layout/PreviewPanel.vue';
import LegalFooter from '@stamhoofd/components/navigation/LegalFooter.vue';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage.ts';
import { Toast, ToastButton } from '@stamhoofd/frontend-notifications/Toast';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import ImageComponent from '@stamhoofd/components/views/ImageComponent.vue';
import CartItemView from '@stamhoofd/components/views/CartItemView.vue';
import OrderHint from '@stamhoofd/components/views/OrderHint.vue';
import { UrlHelper } from '@stamhoofd/networking/UrlHelper';
import type { Payment, Product } from '@stamhoofd/structures';
import { Cart, CartItem, PaymentStatus, WebshopLayout, WebshopOrderMode } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, onActivated, onDeactivated, onMounted, ref, toRaw, useTemplateRef, watch } from 'vue';
import { useCheckoutManager } from '../composables/useCheckoutManager';
import { useWebshopManager } from '../composables/useWebshopManager';
import type { CheckoutStep } from './checkout/CheckoutStepsManager';
import { CheckoutStepsManager } from './checkout/CheckoutStepsManager';
import CrowdfundingBar from './components/CrowdfundingBar.vue';
import WebshopCartButton from './components/WebshopCartButton.vue';
import WebshopPlatformFooter from './components/WebshopPlatformFooter.vue';
import WebshopProducts from './components/WebshopProducts.vue';
import { getCartComponent } from './checkout/getCartComponent';
import { getOrderComponent } from './orders/getOrderComponent';
import { productHasChoices } from './products/productList';
import { getUnavailableItems, getVisibleCategories, getVisibleProducts } from './products/visibleProducts';

const present = usePresent();
const show = useShow();
const navigationController = useNavigationController();

const webshopManager = useWebshopManager();
const checkoutManager = useCheckoutManager();
const organization = computed(() => webshopManager.organization);
// Not reactive itself, because it is always replaced: tracking every property makes long lists slow
const webshop = computed(() => toRaw(webshopManager.webshop));
const orderMode = computed(() => webshop.value.orderMode);
const cartEnabled = computed(() => webshop.value.shouldEnableCart);
const cartCount = computed(() => checkoutManager.cart.count);
// Before the form on the page adds its item to the cart
const startedWithEmptyCart = checkoutManager.cart.count === 0;
const showCartButton = computed(() => cartEnabled.value && cartCount.value > 0);
const webshopLayout = computed(() => webshop.value.meta.layout);
// Whether the ordering part fits next to the content
const previewWide = ref(false);
const checkout = computed(() => checkoutManager.checkout);
const cart = computed(() => checkoutManager.cart);
const bannerImage = computed(() => webshop.value.meta.coverPhoto?.getResolutionForSize(Math.min(document.documentElement.clientWidth - 30, 900), undefined));
const bannerImageSrc = computed(() => bannerImage.value?.file.getPublicPath());
const bannerImageWidth = computed(() => bannerImage.value?.width);
const bannerImageHeight = computed(() => bannerImage.value?.height);
// Not in the preview in the dashboard: e.g. analytics would count the visits of administrators
if (!webshopManager.preview) {
    injectCustomCode(webshopManager.webshop);
}

useMetaInfo({
    title: `${webshopManager.webshop.meta.name} | ${webshopManager.organization.name}`,
    options: {
        key: MetaKey.Routing,
    },
    meta: [
        {
            id: 'description',
            name: 'description',
            content: webshopManager.webshop.meta.description.text,
        },
        {
            id: 'og:site_name',
            name: 'og:site_name',
            content: webshopManager.organization.name,
        },
        {
            id: 'og:title',
            name: 'og:title',
            content: webshopManager.webshop.meta.title ?? webshopManager.webshop.meta.name,
        },
        {
            id: 'og:image',
            name: 'og:image',
            content: bannerImageSrc,
        },
        {
            id: 'og:image:width',
            name: 'og:image:width',
            content: bannerImageWidth,
        },
        {
            id: 'og:image:height',
            name: 'og:image:height',
            content: bannerImageHeight,
        },
        {
            id: 'og:image:type',
            name: 'og:image:type',
            content: computed(() => bannerImageSrc.value === undefined ? undefined : bannerImageSrc.value.endsWith('.png') ? 'image/png' : 'image/jpeg'),
        },
    ],
});

const openingCheckout = ref(false);

/**
 * @param reload Reload the webshop first, e.g. so the seats step starts from the latest taken seats
 */
async function openCheckout(animated = true, reload = false) {
    // A second click while the webshop is loading would open the same step twice
    if (openingCheckout.value) {
        return;
    }
    openingCheckout.value = true;
    try {
        if (!reload) {
            // An earlier order can be canceled in the meantime
            await checkoutManager.updateCustomer();
        }
        // Force a save if nothing changed (to fix timeSlot + updated data)
        const nextStep = await CheckoutStepsManager.for(checkoutManager).getNextStep(undefined, reload);
        if (!nextStep) {
            throw new SimpleError({
                code: 'missing_config',
                message: $t('%Xt'),
            });
        }

        await show({
            animated,
            adjustHistory: animated,
            components: [await CheckoutStepsManager.for(checkoutManager).getStepComponent(nextStep)],
        });
    } catch (e) {
        reportBrowserException('browser.webshop.modern_webshop_view', e);
        console.error(e);
        Toast.fromError(e).show();
    } finally {
        openingCheckout.value = false;
    }
}

/**
 * Cart and checkout steps live on the navigation controller of the webshop itself
 */
async function openCart(animated = true, components: ComponentWithProperties[] = []) {
    if (!cartEnabled.value && components.length === 0) {
        await openCheckout(animated);
        return;
    }

    let first: ComponentWithProperties[] = [];
    if (cartEnabled.value) {
        first = [await getCartComponent()];
    } else if (stepProduct.value) {
        first = [getSingleProductComponent(stepProduct.value, { completedBefore: components.length > 0 })];
    }

    await show({
        animated,
        adjustHistory: animated,
        components: [...first, ...components],
    });
}

/**
 * Back to the cart when it is already open (e.g. from the cart button), otherwise open it
 */
async function showCart() {
    if (await CheckoutStepsManager.popToUrl(navigationController.value, 'cart')) {
        return;
    }
    await openCart(true);
}

/**
 * Single mode: the cart only holds the item of the one product. Returns that item, added to the cart when missing,
 * so the form edits it in place and every change is stored right away (live editing).
 */
function getLiveCartItem(product: Product): CartItem {
    const existing = checkoutManager.cart.items.find(i => i.product.id === product.id);
    if (existing) {
        try {
            // Only refresh it against the webshop: a half filled in item is kept as is
            existing.validate(webshop.value, Cart.create({}), { refresh: true, admin: false, validateSeats: CheckoutStepsManager.for(checkoutManager).allSeatsChosen, validateDetails: false });
            saveLiveCartItem(existing);
            return existing;
        } catch (e) {
            reportBrowserException('browser.webshop.modern_webshop_view', e);
            console.error(e);

            if (isSimpleError(e) && (e.meta as any)?.recoverable) {
                // E.g. a chosen seat that got taken, or fewer left than chosen: keep the item, the form shows the error
                existing.cartError = e;
                if (!webshop.value.asksAmount(existing.product, { admin: false }) && existing.amount > 1) {
                    // The form has no field to lower the amount
                    existing.amount = 1;
                    Toast.fromError(e).show();
                }
                saveLiveCartItem(existing);
                return existing;
            }
        }
    }
    const item = CartItem.createDefault(product, checkoutManager.cart, webshop.value, { admin: false });
    saveLiveCartItem(item);
    return item;
}

function saveLiveCartItem(item: CartItem) {
    // Also drops the other items, e.g. the units of the bulk order mode when the order mode changed
    if (checkoutManager.cart.items.length !== 1 || checkoutManager.cart.items[0] !== item) {
        checkoutManager.cart.clear();
        checkoutManager.cart.addItem(item, false);
    }
    checkoutManager.saveCart();
}

function startBulkOrder() {
    if (cartCount.value === 0) {
        Toast.warning($t('%Zzb')).show();
        return;
    }
    openCheckout(true, true).catch(reportCaughtException('browser.webshop.modern_webshop_view'));
}

/**
 * Single mode: open the cart item view of the product as the first checkout step, or start the checkout right away
 * when that step has nothing to show
 */
function openSingleProduct(product: Product, animated = true) {
    if (!hasProductStep(product)) {
        getLiveCartItem(product);
        openCheckout(animated).catch(reportCaughtException('browser.webshop.modern_webshop_view'));
        return;
    }
    show({
        animated,
        adjustHistory: animated,
        components: [getSingleProductComponent(product)],
    }).catch(reportCaughtException('browser.navigation.show'));
}

/**
 * The first step of the checkout: the checkout is pushed on top of it, so the progress can return to it
 *
 * @param options.completedBefore Opened below a later step (e.g. after a reload), so the visitor only sees it when returning
 */
function getSingleProductComponent(product: Product, options: { completedBefore?: boolean } = {}) {
    const cartItem = getLiveCartItem(product);
    const component = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('@stamhoofd/components/views/CartItemView.vue'), {
            admin: false,
            cartItem,
            oldItem: cartItem,
            cart: cart.value,
            webshop: webshop.value,
            checkout: checkout.value,
            saveHandler: onAddEmbeddedItem,
            liveSaveHandler: saveLiveCartItem,
            completedBefore: options.completedBefore ?? false,
        }),
    });
    component.provide.reactive_navigation_url = new ReactiveUrl({ url: CheckoutStepsManager.productUrl });
    return component;
}

// 2 minutes in advance already
const closed = computed(() => webshop.value.isClosed(2 * 60 * 1000) || !organization.value.meta.packages.useWebshops);
const almostClosed = computed(() => webshop.value.isClosed(6 * 60 * 60 * 1000) && !closed.value);
const showOpenAt = computed(() => closed.value && webshop.value.opensInTheFuture());
const products = computed(() => getVisibleProducts(webshop.value));

// The codes of a signed in customer, or of a link, can still show hidden products
const checkingCodes = ref(checkoutManager.dependsOnCustomer || UrlHelper.shared.getParts()[0] === 'code');
const productsCanChange = computed(() => checkingCodes.value && webshopManager.hasHiddenProducts);
// The only product is preselected, or gets its form on the page: not when others can still appear next to it
const waitsForCodes = computed(() => productsCanChange.value && !closed.value && products.value.length <= 1);

const hasDescription = computed(() => !webshop.value.meta.description.isEmpty);

// Next to the content, above the products. The embedded form defaults to the name of the product instead
const orderListTitle = computed(() => webshop.value.meta.orderTitle || getProductListTitle(webshop.value));

/**
 * Single mode with one product: the order form is shown on the page itself instead of an order button.
 * When the content is stacked above the ordering part, only when the product does not clash with the webshop content:
 * a product photo, or a product description below the webshop description, belongs in a separate step.
 */
const embeddedProduct = computed(() => {
    if (waitsForCodes.value || closed.value || orderMode.value !== WebshopOrderMode.Single || products.value.length !== 1) {
        return null;
    }
    const product = products.value[0];

    // The split layout shows the form next to the content while it fits, otherwise it behaves like the stacked layout
    if (webshopLayout.value === WebshopLayout.Split && previewWide.value) {
        return product;
    }

    const productHasDescription = !product.description.isEmpty;
    if (product.images.length > 0 || (hasDescription.value && productHasDescription)) {
        return null;
    }
    return product;
});

// Single mode with one product, without the form on the page: an order button opens the product as the first checkout step
const orderButtonProduct = computed(() => {
    if (waitsForCodes.value || embeddedProduct.value || orderMode.value !== WebshopOrderMode.Single || products.value.length !== 1) {
        return null;
    }
    return products.value[0];
});

/**
 * Single mode without the form on the page: the product that opens as the first checkout step. With several products
 * it is the one the visitor picked, which is the product of the item in the cart.
 */
const stepProduct = computed(() => {
    if (orderButtonProduct.value) {
        return orderButtonProduct.value;
    }
    if (orderMode.value !== WebshopOrderMode.Single || products.value.length <= 1) {
        return null;
    }
    const productId = cart.value.items[0]?.product.id;
    const product = products.value.find(p => p.id === productId);
    return product && hasProductStep(product) ? product : null;
});

/**
 * With several products, the list on the webshop already shows the description and photos of a product: its step is
 * only useful when there is something to choose
 */
function hasProductStep(product: Product) {
    return products.value.length === 1 || productHasChoices(product, webshop.value);
}

const canOrder = computed(() => (!closed.value || showOpenAt.value) && products.value.length > 0 && !waitsForCodes.value);

// Only in the split layout: the stacked layout shows the products or the form below the content
const showPreview = computed(() => {
    if (webshopLayout.value !== WebshopLayout.Split) {
        return false;
    }
    if (embeddedProduct.value) {
        return true;
    }
    // Without room for the form next to the description, the order button is shown below it, like in the stacked layout
    if (orderButtonProduct.value) {
        return false;
    }
    return canOrder.value;
});

/**
 * Below the content, a long description can push the ordering part below the screen: the hint points to it. Not needed when
 * the ordering part is next to the content (see showColumnOrderHint), or when the cart button already sticks to the bottom of the screen. Not before
 * the webshop opens: the products can be viewed, but ordering is not pushed forward yet.
 */
const showOrderHint = computed(() => {
    if (closed.value || (showPreview.value && previewWide.value) || showCartButton.value) {
        return false;
    }
    return canOrder.value;
});

/**
 * Next to the content, the products are always on the screen. The form of one product is not: its photos and description
 * can push the button below the screen.
 */
const showColumnOrderHint = computed(() => showPreview.value && previewWide.value && !!embeddedCartItem.value);

const embeddedForm = useTemplateRef<InstanceType<typeof CartItemView>>('embeddedForm');
const productsPart = useTemplateRef<InstanceType<typeof WebshopProducts>>('productsPart');

/**
 * The hint is needed until the visitor sees how to order: the button at the end of the form on the page, the order button
 * of one product, or the products. A form without that button (e.g. a sold out product) gets no hint.
 */
const orderHintTarget = computed((): HTMLElement | null => {
    if (embeddedCartItem.value) {
        return embeddedForm.value?.orderButton ?? null;
    }
    if (orderButtonProduct.value) {
        return productsPart.value?.orderButton ?? null;
    }
    return (productsPart.value?.$el as HTMLElement | undefined) ?? null;
});

function getFormStart() {
    return embeddedForm.value?.getFormStart() ?? null;
}

// The same text as the button the hint leads to
const orderHintText = computed(() => embeddedForm.value?.orderButtonText ?? productsPart.value?.orderButtonText ?? '');

// Single: what was chosen before this page loaded, because the page can put another product in the cart
const chosenProductId = orderMode.value === WebshopOrderMode.Single ? cart.value.items[0]?.product.id : undefined;

function isChoiceAvailable() {
    return !chosenProductId || products.value.some(p => p.id === chosenProductId);
}

/**
 * Single: drops the chosen product when it can't be ordered any more, e.g. because its code is used up, and tells the customer.
 * Otherwise they could order the only product that is left without noticing.
 */
function dropUnavailableChoice() {
    if (webshopManager.preview || closed.value || productsCanChange.value || orderMode.value !== WebshopOrderMode.Single) {
        return;
    }
    const items = getUnavailableItems(webshop.value, cart.value);
    if (items.length === 0) {
        return;
    }
    for (const item of items) {
        cart.value.removeItem(item);
    }
    checkoutManager.saveCart();
    // The cart can also be left over from an order that used the code
    Toast.warning($t('Wat je gekozen had, kan je niet meer bestellen. Heb je al besteld? Kijk dan in je e-mails.')).show();
}

const embeddedCartItem = ref(null) as Ref<CartItem | null>;
// Not while a step of the checkout is open, or about to open: when a code can no longer be used, the only product that is left would replace
// the one that was chosen
const isActive = ref(true);
onActivated(() => {
    isActive.value = true;
});
onDeactivated(() => {
    isActive.value = false;
});
// Also when the checkout is replaced (e.g. cleared after an order), so the form keeps editing the item in the cart
watch([embeddedProduct, products, checkout, isActive, openingCheckout], ([product]) => {
    if (!isActive.value || openingCheckout.value) {
        return;
    }
    dropUnavailableChoice();
    embeddedCartItem.value = product ? getLiveCartItem(product) : null;
}, { immediate: true });
const categories = computed(() => getVisibleCategories(webshop.value));

/**
 * The toast after adding an item covers the buttons at the bottom of the cart and of a product: it closes as soon as
 * either opens (pushing the cart deactivates this view, a product opens with a click in the products), or when the visitor scrolls
 */
let cartToast: Toast | null = null;

function hideCartToast() {
    cartToast?.hide();
    cartToast = null;
}

onDeactivated(hideCartToast);

function onAddItem(cartItem: CartItem, oldItem: CartItem | null, args: { dismiss: ReturnType<typeof useDismiss> } | null) {
    if (cartEnabled.value) {
        if (args) {
            args.dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
        }

        if (oldItem) {
            checkoutManager.cart.replaceItem(oldItem, cartItem);
        } else {
            checkoutManager.cart.addItem(cartItem);
        }
        checkoutManager.saveCart();

        // Stay in the webshop to add more, the cart opens from the toast or the cart button
        hideCartToast();
        cartToast = Toast.success($t('%Zym', { name: cartItem.product.name }))
            .setButton(new ToastButton($t('%Zys'), () => {
                showCart().catch(reportCaughtException('browser.webshop.modern_webshop_view'));
            }))
            .setTestId('cart-added-toast')
            .show();
    } else {
        checkoutManager.cart.clear();
        if (args) {
            args.dismiss({ force: true }).catch(reportCaughtException('browser.navigation.dismiss'));
        }
        checkoutManager.cart.addItem(cartItem);
        checkoutManager.saveCart();
        openCheckout(true).catch(reportCaughtException('browser.webshop.modern_webshop_view'));
    }
}

function onAddEmbeddedItem(cartItem: CartItem, oldItem: CartItem | null, component: { dismiss: ReturnType<typeof useDismiss>; canDismiss: boolean }) {
    // The form itself is part of the page or a checkout step and can't be dismissed, but the seat selection it presents on top can
    onAddItem(cartItem, oldItem, component.canDismiss ? component : null);
}

function validateCart() {
    if (productsCanChange.value && orderMode.value === WebshopOrderMode.Single) {
        // The chosen product can still become visible: validated once the codes are loaded
        return;
    }
    dropUnavailableChoice();
    try {
        if (webshop.value.orderMode === WebshopOrderMode.Bulk) {
            cart.value.splitIntoUnits();
        } else if (webshop.value.orderMode === WebshopOrderMode.Cart) {
            // Combine the units of a cart that was saved in bulk mode again, like adding them to the cart one by one
            const grouped = cart.value.grouped();
            if (grouped.items.length !== cart.value.items.length) {
                cart.value.items = grouped.items;
            }
        }
        // Only the items in a cart are always complete. Bulk collects the seats and details during the checkout, and single
        // edits the item with the form, before the seats are chosen. Once all seats are chosen, one can be taken by someone else.
        const validateSeats = cartEnabled.value || CheckoutStepsManager.for(checkoutManager).allSeatsChosen;
        cart.value.validate(webshopManager.webshop, false, { validateSeats, validateDetails: cartEnabled.value });
    } catch (e) {
        reportBrowserException('browser.webshop.modern_webshop_view', e);
        console.error(e);
    }
    checkoutManager.saveCart();
}

/**
* Update cart
*/
async function check() {
    validateCart();
    if (await checkoutManager.updateCustomer()) {
        validateCart();
    }
}

/**
 * Unlike the cart, a link has no input that shows the progress and the result
 */
async function applyCodeFromLink(code: string) {
    const toast = new Toast($t('%NX'), 'spinner').setHide(null).show();

    try {
        if (await checkoutManager.applyCode(code)) {
            // The cart doesn't show a code that only unlocks products: the visitor needs the list of products
            const discountCode = checkout.value.discountCodes.find(c => c.code === code);
            if (cartEnabled.value && !discountCode?.onlyUnlocks) {
                openCart(false).catch(reportCaughtException('browser.webshop.modern_webshop_view'));
            }
            new Toast($t('%Xd'), 'success primary').setHide(10 * 1000).show();
        } else {
            new Toast($t('%Xe') + ' ' + code, 'red error').setHide(10 * 1000).show();
        }
    } finally {
        toast.hide();
    }
}

onMounted(() => {
    const path = UrlHelper.shared.getParts();
    const params = UrlHelper.shared.getSearchParams();
    UrlHelper.shared.clear();

    const resolvingPayment = path.length === 1 && path[0] === 'payment' && !!params.get('id');
    // Not yet while its order still counts for the stock, the maximum and the codes: only when its payment failed, or when the
    // customer tries again
    const checks: Promise<unknown>[] = resolvingPayment ? [] : [check()];
    if (path.length === 2 && path[0] === 'code') {
        checks.push(applyCodeFromLink(path[1]));
    }
    const checked = Promise.all(checks).catch(reportCaughtException('browser.webshop.modern_webshop_view')).finally(() => {
        checkingCodes.value = false;
        if (!resolvingPayment) {
            validateCart();
        }
    });
    // Whether the product is a step of the checkout is only known once the products are. The product itself can be hidden
    // again, when its code can no longer be used.
    const whenReady = (open: () => void) => {
        if (productsCanChange.value && orderMode.value === WebshopOrderMode.Single) {
            checked.then(open).catch(reportCaughtException('browser.webshop.modern_webshop_view'));
        } else {
            open();
        }
    };

    if (path.length === 2 && path[0] === 'order') {
        const orderId = path[1];
        show({
            animated: false,
            adjustHistory: false,
            components: [
                getOrderComponent({ orderId }),
            ],
            url: path.join('/'),
        }).catch(reportCaughtException('browser.navigation.show'));
    } else if (path.length === 2 && path[0] === 'tickets') {
        const secret = path[1];
        present({
            animated: false,
            adjustHistory: false,
            components: [
                AsyncComponent(() => import('./orders/TicketView.vue'), { secret }),
            ],
            url: path.join('/'),
        }).catch(reportCaughtException('browser.navigation.present'));
    } else if (resolvingPayment) {
        const paymentId = params.get('id');
        const cancel = params.get('cancel') === 'true';

        show({
            adjustHistory: false,
            animated: false,
            force: true,
            components: [
                AsyncComponent(() => import('@stamhoofd/components/payments/PaymentPendingView.vue'), {
                    server: webshopManager.server,
                    paymentId,
                    cancel,
                    retryHandler: () => {
                        check().catch(reportCaughtException('browser.webshop.modern_webshop_view'));
                    },
                    finishedHandler: function (navigationActions: NavigationActions & { popup: ReturnType<typeof usePopup> }, payment: Payment | null) {
                        if (payment && payment.status === PaymentStatus.Succeeded) {
                            navigationActions.show({
                                components: [
                                    getOrderComponent({ paymentId: payment.id, success: true }),
                                ],
                                replace: 1, // replace pending view
                                force: true,
                            }).catch(reportCaughtException('browser.navigation.show'));
                        } else {
                            navigationActions.pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));

                            // Force reload webshop (stock will have changed: prevent invalidating the cart)
                            // Update stock in background
                            const checked = webshopManager.reload().then(check).catch((e) => {
                                reportBrowserException('browser.webshop.modern_webshop_view', e);
                                console.error(e);
                            });

                            new CenteredMessage($t('%Je'), $t('%Jf')).addCloseButton(undefined, async () => {
                                await checked;
                                if (!isChoiceAvailable()) {
                                    return;
                                }
                                await resumeStep('/checkout/payment');
                            }).show();
                        }
                    },
                }),
            ],
            url: path.join('/'),
        }).catch(reportCaughtException('browser.navigation.show'));
    } else if (path.length >= 2 && path[0] === 'checkout') {
        // E.g. a link to a checkout step that someone shared: this visitor first has to choose what to order
        if (startedWithEmptyCart && !cartEnabled.value) {
            return;
        }
        // Single: the seats are chosen before the checkout
        if (orderMode.value === WebshopOrderMode.Single && !CheckoutStepsManager.for(checkoutManager).allSeatsChosen) {
            return;
        }
        whenReady(() => {
            if (!isChoiceAvailable()) {
                return;
            }
            resumeStep('/' + path.join('/'), false).catch((e) => {
                reportBrowserException('browser.webshop.modern_webshop_view', e);
                console.error(e);
            });
        });
    } else if (path.length === 1 && path[0] === 'cart' && cartEnabled.value) {
        openCart(false).catch(reportCaughtException('browser.webshop.modern_webshop_view'));
    } else if (path.length === 1 && path[0] === CheckoutStepsManager.productUrl) {
        whenReady(() => {
            if (stepProduct.value && !closed.value && isChoiceAvailable()) {
                openSingleProduct(stepProduct.value, false);
            }
        });
    }
});

async function resumeStep(destination: string, animated = true) {
    // Quickly recreate all steps
    let step: CheckoutStep | undefined = undefined;
    const waitingComponents: Promise<ComponentWithProperties>[] = [];

    while (!step || step.url !== destination) {
        try {
            const nextStep = await CheckoutStepsManager.for(checkoutManager).getNextStep(step?.id);
            if (!nextStep) {
                break;
            }

            waitingComponents.push(CheckoutStepsManager.for(checkoutManager).getStepComponent(nextStep));
            step = nextStep;
        } catch (e) {
            // Possible invalid checkout -> stop here
            reportBrowserException('browser.webshop.modern_webshop_view', e);
            console.error(e);
            break;
        }
    }

    const components = await Promise.all(waitingComponents);
    await openCart(animated, components);
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.modern-webshop-view {
    // Needs a unit: it is added to the safe area in calc()
    --st-vertical-padding: 0px;

    // Only below the content: in the preview (next to or below the content) the preview has its own padding
    > main > .webshop-products, > main > .cart-item-view {
        padding: 30px 0 15px 0;
    }

    .content > h1 {
        @extend %style-title-semihuge;
        padding-bottom: 10px;
    }

    > main > .legal-footer {
        padding-top: 30px;
    }

    // Sticky elements stay above the bottom padding of the scroll area (see main in st-view.scss): move the hint to the
    // bottom of the screen, so no text shows below it
    > main > .order-hint {
        bottom: calc(-1 * max(var(--st-safe-area-bottom, 0px), var(--keyboard-height, 0px), var(--bottom-padding, 0px)));
    }

    // Without a cover photo, the title would touch the bar: same spacing as the top of the column next to the content
    > main > .content:first-child {
        padding-top: 20px;
    }

    // Right below the title (nothing else in the content): the extra space that separates the ordering part from a description is not needed
    > main > .content:has(> h1:only-child) {
        + .webshop-products, + .cart-item-view, + .preview-outlet > .preview-panel-preview {
            padding-top: 10px;
        }
    }
}

// Below the content, the ordering part continues the page without its own background color, so it takes the same
// spacing as in the stacked layout instead of the extra padding of a shaded preview
.modern-webshop-view .preview-outlet:has(> .preview-panel-preview) {
    padding-top: 0;
}

.modern-webshop-view .preview-outlet > .preview-panel-preview {
    padding-top: 30px;
    // The legal footer follows with its own spacing, like in the stacked layout
    padding-bottom: 0;
    background: $color-background;
    --color-current-background: #{$color-background};
    --color-current-background-shade: #{$color-background-shade};
    --color-current-background-shade-darker: #{$color-background-shade-darker};
    --rgb-current-background: var(--rgb-background, 255);
}

// The cart button sticks to the bottom of the column: the bottom padding of the column moves into the preview, so nothing scrolls below the button
.modern-webshop .preview-panel-column {
    padding-bottom: 0;
    // The bar of the WebshopController lies over the column: the order hint scrolls the form to below it
    --st-navigation-bar-correction: var(--st-safe-area-top, 0px);

    .preview-panel-preview {
        padding-bottom: var(--preview-panel-padding-bottom);
    }
}

// The order hint scrolls to these: an order button ends up where the button of the hint was, not against the bottom of the screen
.modern-webshop {
    .cart-item-view.embedded button[type="submit"], .webshop-products, .webshop-products .single-order-button {
        scroll-margin-bottom: calc(15px + max(var(--st-safe-area-bottom, 0px), var(--bottom-padding, 0px)) - var(--order-hint-height, 0px));
    }
}

// The column next to the content is narrow: the order button of the form takes its full width
.modern-webshop .preview-panel-column .cart-item-view.embedded .style-button-bar {
    > .loading-button {
        width: 100%;
        max-width: none;
    }

    .button {
        width: 100%;
    }
}
</style>
