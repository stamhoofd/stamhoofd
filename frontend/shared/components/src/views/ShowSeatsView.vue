<template>
    <div class="st-view show-seats-view shade" :class="{ 'has-masterplan': !!masterplan }">
        <STNavigationBar :disable-dismiss="!allowDismiss" :title="title" />
        <main>
            <h1>{{ title }}</h1>

            <STDefinitionList size="large" :aria-label="$t('%YI')">
                <STDefinitionListColumns :items="seatDescription.map(part => ({ label: part.title, value: part.value }))" />
            </STDefinitionList>

            <SeatingMasterplanBox v-if="seatingPlan && masterplan" :admin="admin" :seating-plan="seatingPlan" :masterplan="masterplan" :seats="seats" :highlight-seats="highlightSeats" />
            <hr v-if="!masterplan">
            <SeatSelectionBox v-if="!masterplan && seatingPlan && seatingPlanSection" :admin="admin" :seating-plan="seatingPlan" :seating-plan-section="seatingPlanSection" :seats="seats" :reserved-seats="reservedSeats" :highlight-seats="highlightSeats" />
        </main>
    </div>
</template>

<script lang="ts" setup>
import STNavigationBar from '#navigation/STNavigationBar.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListColumns from '@stamhoofd/ui/typography/STDefinitionListColumns.vue';
import type { Order, TicketPublic, Webshop } from '@stamhoofd/structures';
import { computed } from 'vue';

import SeatingMasterplanBox from './masterplan/SeatingMasterplanBox.vue';
import SeatSelectionBox from './SeatSelectionBox.vue';

const props = withDefaults(defineProps<{
    ticket: TicketPublic;
    order?: Order | null;
    webshop: Webshop;
    allowDismiss?: boolean;
    /** For someone who scans the ticket, instead of the customer */
    admin?: boolean;
}>(), {
    order: null,
    allowDismiss: true,
    admin: false,
});

const title = computed(() => props.admin ? $t('%Ta') : $t('%kS'));

const seatingPlan = computed(() => {
    const id = props.ticket.getSeatingPlanId();
    return props.webshop.meta.seatingPlans.find(p => p.id === id);
});

/** Not for a seat that is not on the plan anymore, because the zone was deleted after the order */
const masterplan = computed(() => {
    const { seat } = props.ticket;
    return seat && seatingPlan.value?.getSeat(seat) ? seatingPlan.value.completeMasterplan : null;
});

const seatingPlanSection = computed(() => {
    const plan = seatingPlan.value;
    if (!plan) {
        return null;
    }
    const seat = props.ticket.seat;
    if (!seat) {
        return plan.sections[0];
    }
    return plan.sections.find(s => s.id === seat.section) ?? null;
});

const seats = computed(() => {
    const seat = props.ticket.seat;
    if (!seat) {
        return [];
    }
    return [seat];
});

const seatDescription = computed(() => {
    const seat = props.ticket.seat;
    const product = props.ticket.items[0]?.product;
    if (!seat || !product) {
        return [];
    }
    return seat.getName(props.webshop, product);
});

const reservedSeats = computed(() => {
    const product = props.ticket.items[0]?.product;
    if (product) {
        const updatedProduct = props.webshop.products.find(p => p.id === product.id);
        if (updatedProduct) {
            return updatedProduct.reservedSeats;
        }
    }
    return [];
});

const highlightSeats = computed(() => {
    // Other seats from this order (if any)
    if (!props.order) {
        return [];
    }
    const product = props.ticket.items[0]?.product;
    if (!product) {
        return [];
    }
    return props.order.data.cart.items.filter(i => i.product.seatingPlanId === seatingPlan.value?.id && i.product.id === product.id).flatMap(i => i.seats);
});
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;
@use "@stamhoofd/scss/base/text-styles.scss" as *;

.sheet .show-seats-view {
    width: max-content !important;
    min-width: min(100vw, var(--st-sheet-width, 400px));
    max-width: 100vw;
}

.show-seats-view {
    --st-vertical-padding: 0px;
}

.sheet .show-seats-view.has-masterplan {
    --st-sheet-width: 800px;
    width: min(100vw, 800px) !important;
}

.show-seats-view.has-masterplan > main {
    display: flex;
    flex-direction: column;
    padding-bottom: 0;

    > .seating-masterplan-box {
        margin-top: 15px;

        > .view {
            min-height: max(320px, calc(100dvh - 360px));
        }
    }
}
</style>
