<template>
    <SaveView class="bulk-seats-view shade" :class="{ 'has-masterplan': !!seatingPlan?.completeMasterplan }" data-testid="bulk-seats-view" :title="product.name" :loading="loading" :disabled="selectedAmount !== amount" :action="{ type: 'next' }" @save="save">
        <template v-if="seatingPlan">
            <h1>
                {{ $t('%Zz4', { product: product.name }) }}
                <span class="title-suffix">
                    {{ selectedAmount }} / {{ amount }}
                </span>
            </h1>
            <p v-if="productInfo" class="style-description-block">
                {{ productInfo }}
            </p>

            <p class="inline-size style-description">
                <strong>{{ title }}</strong> {{ description }}
            </p>

            <STErrorsDefault :error-box="errorBox" />

            <SeatingPlanChooser :seating-plan="seatingPlan" :seats="seats" :amount="amount" :reserved-seats="reservedSeats" :set-seats="chooseSeats" :get-extra-cost="getExtraCost" />
        </template>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
import { SimpleError } from '@stamhoofd/common-errors';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { getSeatSelectionDescription, getSeatSelectionTitle } from '@stamhoofd/components/helpers/seatSelectionText.ts';
import { useConfirmAccessibleSeats } from '@stamhoofd/components/helpers/useConfirmAccessibleSeats.ts';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import SeatingPlanChooser from '@stamhoofd/components/views/SeatingPlanChooser.vue';
import type { Product, ReservedSeat } from '@stamhoofd/structures';
import { CartReservedSeat } from '@stamhoofd/structures';
import { assignSeatsToItems } from '@stamhoofd/structures/webshops/assignSeatsToItems.js';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref, watch } from 'vue';

import { useCheckoutContinue } from '../../composables/useCheckoutContinue';
import { useCheckoutManager } from '../../composables/useCheckoutManager';
import { useWebshopManager } from '../../composables/useWebshopManager';

const props = defineProps<{
    product: Product;
    continueCheckout: (navigate: NavigationActions) => Promise<void>;
}>();

const checkoutManager = useCheckoutManager();
const webshopManager = useWebshopManager();
const navigationActions = useNavigationActions();
const errorBox = ref<ErrorBox | null>(null);
const loading = ref(false);

const webshop = computed(() => webshopManager.webshop);
// Always read the live product: a reload replaces the webshop (and its reserved seats)
const product = computed(() => webshop.value.products.find(p => p.id === props.product.id) ?? props.product);
// Every bulk cart item is one unit, so one seat per item
const items = computed(() => checkoutManager.cart.items.filter(i => i.product.id === props.product.id));
const amount = computed(() => items.value.length);
const seats = ref<CartReservedSeat[]>(items.value.flatMap(i => i.seats));
const selectedAmount = computed(() => seats.value.length);
const seatingPlan = computed(() => webshop.value.meta.seatingPlans.find(p => p.id === product.value.seatingPlanId));

const title = computed(() => getSeatSelectionTitle(amount.value, selectedAmount.value) + '.');
const description = computed(() => getSeatSelectionDescription(amount.value));

// Date and location so the visitor knows which performance these seats are for
const productInfo = computed(() => {
    const parts: string[] = [];
    if (product.value.dateRange) {
        parts.push(Formatter.capitalizeFirstLetter(product.value.dateRange.toString()));
    }
    if (product.value.location) {
        parts.push(product.value.location.name.toString());
    }
    return parts.join(' • ');
});

// Seats reserved by this order (when editing) stay selectable
const reservedSeats = computed(() => {
    const ownReserved = items.value.flatMap(i => i.reservedSeats);
    return product.value.reservedSeats.filter(r => !ownReserved.find(rr => rr.equals(r)));
});

const confirmAccessibleSeats = useConfirmAccessibleSeats(() => seatingPlan.value);

function chooseSeats(newSeats: ReservedSeat[]) {
    confirmAccessibleSeats(seats.value, newSeats, () => setSeats(newSeats));
}

// The full price when not all items pay the same for a seat
function getExtraCost(price: number) {
    const costs = items.value.map(i => i.getExtraCost(price));
    return costs.length > 0 && costs.every(c => c === costs[0]) ? costs[0] : price;
}

// The seat selection drops the seats that got taken since they were chosen: tell which ones
const takenSeats = seats.value.filter(s => seatingPlan.value && !seatingPlan.value.isValidSeat(s, reservedSeats.value));
if (takenSeats.length > 0) {
    errorBox.value = new ErrorBox(new SimpleError({
        code: 'seats_unavailable',
        message: 'Seats unavailable',
        human: $t('%sK') + ' ' + takenSeats.map(s => s.getNameString(webshop.value, product.value)).join(', '),
    }));
}

function setSeats(newSeats: ReservedSeat[]) {
    seats.value = newSeats.map(s => CartReservedSeat.create(s));
}

// Units can be dropped while this step stays mounted (e.g. when the stock dropped): keep one seat per unit
watch(amount, (amount) => {
    if (seats.value.length > amount) {
        seats.value = seats.value.slice(0, amount);
    }
});

// A reload (e.g. after a seat got taken during the checkout) can make selected seats unavailable while this step
// stays mounted below the later steps: drop them, so they can't be confirmed again
watch(reservedSeats, (reserved) => {
    const plan = seatingPlan.value;
    if (plan && seats.value.some(s => !plan.isValidSeat(s, reserved))) {
        seats.value = seats.value.filter(s => plan.isValidSeat(s, reserved));
    }
});

useCheckoutContinue(save);

async function save() {
    if (loading.value || !seatingPlan.value) {
        return;
    }

    if (seatingPlan.value.requireOptimalReservation) {
        const adjusted = seatingPlan.value.adjustSeatsForBetterFit(seats.value, reservedSeats.value);

        if (adjusted) {
            setSeats(adjusted);
            errorBox.value = new ErrorBox(new SimpleError({
                code: 'adjusted',
                message: $t('%12b'),
            }));
            return;
        }
    }

    if (seats.value.length !== amount.value) {
        errorBox.value = new ErrorBox(new SimpleError({
            code: 'invalid_seats',
            message: 'Invalid seats',
            human: getSeatSelectionTitle(amount.value, seats.value.length),
        }));
        return;
    }

    loading.value = true;
    errorBox.value = null;

    for (const seat of seats.value) {
        seat.calculatePrice(seatingPlan.value);
    }
    assignSeatsToItems(items.value, seats.value);
    checkoutManager.saveCart();

    try {
        await props.continueCheckout(navigationActions);
    } catch (e) {
        reportBrowserException('browser.webshop.bulk_seats_view', e);
        console.error(e);
        errorBox.value = new ErrorBox(e);
    }
    loading.value = false;
}
</script>

<style lang="scss">
.sheet .bulk-seats-view, .popup .bulk-seats-view {
    width: max-content !important;
    min-width: min(100vw, var(--st-sheet-width, 400px));
    max-width: 100vw;
}

.sheet .bulk-seats-view.has-masterplan, .popup .bulk-seats-view.has-masterplan {
    --st-sheet-width: 1100px;
    width: min(100vw, 1100px) !important;
}

.bulk-seats-view.has-masterplan .seating-masterplan-box > .view {
    min-height: max(300px, calc(100dvh - 430px));
}
</style>
