<template>
    <form class="st-view choose-seats-view shade" data-testid="choose-seats-view" @submit.prevent="save">
        <STNavigationBar :title="title" />
        <main v-if="seatingPlan">
            <h1>
                {{ title }}
                <span v-if="amount" class="title-suffix">
                    {{ selectedAmount }} / {{ amount }}
                </span>
            </h1>
            <p class="inline-size style-description">
                {{ description }}
            </p>

            <STErrorsDefault :error-box="errorBox" />

            <SeatCategoryLegend :seating-plan="seatingPlan" :admin="admin" :get-extra-cost="price => cartItem.getExtraCost(price)" />

            <div v-for="(seatingPlanSection, index) of seatingPlan.sections" :key="seatingPlanSection.id" class="container">
                <hr v-if="index > 0">
                <h2 v-if="seatingPlan.sections.length > 1 && seatingPlanSection.name">
                    {{ seatingPlanSection.name }}
                </h2>

                <SeatSelectionBox :seating-plan="seatingPlan" :seating-plan-section="seatingPlanSection" :seats="cartItem.seats" :amount="cartItem.amount" :reserved-seats="reservedSeats" :highlight-seats="highlighedSeats" :set-seats="setSeats" :admin="admin" />
            </div>
        </main>

        <STToolbar>
            <template #right>
                <LoadingButton :loading="loading">
                    <button class="button primary" type="submit" :disabled="selectedAmount !== amount" data-testid="confirm-seats-button">
                        <span>{{ $t('%X9') }}</span>
                        <span v-if="buttonPrice" class="button-total">{{ formatPrice(buttonPrice) }}</span>
                        <span class="icon arrow-right" />
                    </button>
                </LoadingButton>
            </template>
        </STToolbar>
    </form>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '#errors/reportCaughtException';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { useContext } from '#hooks/useContext.ts';
import LoadingButton from '#navigation/LoadingButton.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import STToolbar from '#navigation/STToolbar.vue';
import { SimpleError } from '@stamhoofd/common-errors';
import { useCanDismiss, useDismiss } from '@stamhoofd/browser-navigation';
import type { CartItem, Checkout, ReservedSeat, Webshop } from '@stamhoofd/structures';
import { CartReservedSeat } from '@stamhoofd/structures';
import { computed, ref } from 'vue';

import { getCartItemButtonPrice, priceCartItem } from '#helpers/priceCartItem.ts';
import { getSeatSelectionDescription, getSeatSelectionTitle } from '#helpers/seatSelectionText.ts';
import SeatCategoryLegend from './SeatCategoryLegend.vue';
import SeatSelectionBox from './SeatSelectionBox.vue';
import { validateUitpasNumbers } from './validateUitpasNumbers';

const props = withDefaults(defineProps<{
    admin?: boolean;
    cartItem: CartItem;
    oldItem?: CartItem | null;
    webshop: Webshop;
    checkout: Checkout;
    saveHandler: (
        newItem: CartItem,
        oldItem: CartItem | null,
        component: { dismiss: ReturnType<typeof useDismiss>; canDismiss: boolean },
    ) => void;
}>(), {
    admin: false,
    oldItem: null,
});

const dismiss = useDismiss();
const canDismiss = useCanDismiss();
const context = useContext();
const owner = useRequestOwner();
const loading = ref(false);
const errorBox = ref<ErrorBox | null>(null);
const amount = computed(() => props.cartItem.amount);
const selectedAmount = computed(() => props.cartItem.seats.length);
const seatingPlan = computed(() => props.webshop.meta.seatingPlans.find(p => p.id === props.cartItem.product.seatingPlanId));
const cart = computed(() => props.checkout.cart);
const cartEnabled = computed(() => props.webshop.shouldEnableCart);

const title = computed(() => getSeatSelectionTitle(amount.value, selectedAmount.value));
const description = computed(() => getSeatSelectionDescription(amount.value));

function setSeats(seats: ReservedSeat[]) {
    if (loading.value) {
        // The seats are being confirmed
        return;
    }
    props.cartItem.seats = seats.map(s => CartReservedSeat.create(s));
}

const reservedSeats = computed(() => {
    const planId = props.cartItem.product.seatingPlanId;
    return [
        ...props.cartItem.product.reservedSeats,
        ...cart.value.items.filter(i => i.product.seatingPlanId === planId && i.product.id === props.cartItem.product.id).flatMap(i => i.seats).filter(r => !props.oldItem?.seats.find(rr => rr.equals(r))),
    ].filter(r => !props.cartItem.reservedSeats.find(rr => rr.equals(r)));
});

const highlighedSeats = computed(() => {
    const planId = props.cartItem.product.seatingPlanId;
    return cart.value.items.filter(i => i.product.seatingPlanId === planId && i.product.id === props.cartItem.product.id).flatMap(i => i.seats).filter(r => !props.oldItem?.seats.find(rr => rr.equals(r)));
});

// Only once all seats are chosen, because the extra costs depend on them
const buttonPrice = computed(() => {
    if (props.admin || selectedAmount.value !== amount.value) {
        return null;
    }
    return getCartItemButtonPrice({ ...priceCartItem(props), webshop: props.webshop });
});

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
            validateSeats: true,
        });

        if (props.cartItem.product.uitpasEvent && props.cartItem.productPrice.reducesExtraCosts) {
            // The tariff depends on the price of the chosen seats
            if (!await validateUitpasNumbers(props.cartItem, context.value.optionalAuthenticatedServer, owner, { confirmPriceChange: true })) {
                return false;
            }
        }
    } catch (e) {
        reportBrowserException('browser.components.choose_seats_view', e);
        console.error(e);
        errorBox.value = new ErrorBox(e);
        return false;
    }
    errorBox.value = null;
    return true;
}

async function save() {
    if (loading.value) {
        return;
    }

    if (seatingPlan.value?.requireOptimalReservation && !props.admin) {
        const adjusted = seatingPlan.value.adjustSeatsForBetterFit(props.cartItem.seats, reservedSeats.value);

        if (adjusted) {
            setSeats(adjusted);
            errorBox.value = new ErrorBox(new SimpleError({
                code: 'adjusted',
                message: $t('%12b'),
            }));
            return;
        }
    }

    loading.value = true;
    const isValid = await validate();
    loading.value = false;
    if (!isValid) {
        return;
    }

    try {
        props.saveHandler(props.cartItem, props.oldItem, {
            dismiss,
            canDismiss: canDismiss.value,
        });
    } catch (e) {
        reportBrowserException('browser.components.choose_seats_view', e);
        console.error(e);
        errorBox.value = new ErrorBox(e);
        return;
    }
    errorBox.value = null;
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.sheet .choose-seats-view {
    width: max-content !important;
    min-width: min(100vw, var(--st-sheet-width, 400px));
    max-width: 100vw;
}

.choose-seats-view .button-total {
    opacity: 0.7;
    padding-left: 5px;
}
</style>
