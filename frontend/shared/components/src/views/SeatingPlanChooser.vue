<template>
    <div class="seating-plan-chooser" :class="{ 'on-masterplan': !!masterplan }">
        <!-- The masterplan is a drawing, so with a keyboard or screen reader you choose from the list. Only visible when it has the focus. -->
        <STButton v-if="seatingPlan.completeMasterplan" variant="text" class="seat-list-button" :class="{ active: showList }" data-testid="seat-list-button" @click="showList = !showList">
            <template v-if="onClickSeat">
                {{ showList ? $t('Toon de plattegrond') : $t('Toon de plaatsen in een lijst') }}
            </template>
            <template v-else>
                {{ showList ? $t('%abJ') : $t('%aeu') }}
            </template>
        </STButton>

        <SeatingMasterplanBox v-if="masterplan" :seating-plan="seatingPlan" :masterplan="masterplan" :seats="seats" :amount="amount" :reserved-seats="reservedSeats" :highlight-seats="highlightSeats" :set-seats="setSeats" :on-click-seat="onClickSeat" :on-hover-seat="onHoverSeat" :admin="admin" :get-extra-cost="getExtraCost" />

        <template v-else>
            <SeatCategoryLegend :seating-plan="seatingPlan" :admin="admin" :get-extra-cost="getExtraCost" />
            <div v-for="(section, index) of seatingPlan.sections" :key="section.id" class="container">
                <STSeparator v-if="index > 0" />
                <STTitle v-if="seatingPlan.sections.length > 1 && section.name.length > 0" :level="2">
                    {{ section.name }}
                </STTitle>

                <SeatSelectionBox :seating-plan="seatingPlan" :seating-plan-section="section" :seats="seats" :amount="amount" :reserved-seats="reservedSeats" :highlight-seats="highlightSeats" :set-seats="setSeats" :on-click-seat="onClickSeat" :on-hover-seat="onHoverSeat" :admin="admin" />
            </div>
        </template>
    </div>
</template>

<script lang="ts" setup>
import type { ReservedSeat, SeatingPlan } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { computed, ref } from 'vue';

import SeatingMasterplanBox from './masterplan/SeatingMasterplanBox.vue';
import SeatCategoryLegend from './SeatCategoryLegend.vue';
import SeatSelectionBox from './SeatSelectionBox.vue';

/** Choose seats on the masterplan, or from the rows of every zone below each other */
const props = withDefaults(defineProps<{
    seatingPlan: SeatingPlan;
    seats: ReservedSeat[];
    amount?: number;
    reservedSeats: ReservedSeat[];
    /** Taken by the customer in another item of the cart, or scanned in the occupancy */
    highlightSeats?: ReservedSeat[];
    setSeats?: (seats: ReservedSeat[]) => void;
    /** Instead of `setSeats`, to see who has which seat: every seat can be clicked and nothing is chosen */
    onClickSeat?: (seat: ReservedSeat) => void;
    onHoverSeat?: (seat: ReservedSeat) => void;
    admin?: boolean;
    /** What is charged for a category with the given extra price, when that is not the full price. No price is shown for 0. */
    getExtraCost?: (price: number) => number;
}>(), {
    amount: undefined,
    highlightSeats: () => [],
    setSeats: undefined,
    onClickSeat: undefined,
    onHoverSeat: undefined,
    admin: false,
    getExtraCost: (price: number) => price,
});

const showList = ref(false);
const masterplan = computed(() => showList.value ? null : props.seatingPlan.completeMasterplan);
</script>

<style lang="scss">
.seating-plan-chooser {
    &.on-masterplan {
        flex-grow: 1;
        display: flex;
        flex-direction: column;
    }

    > .seat-list-button {
        align-self: flex-start;
        margin-bottom: 15px;

        &:not(:focus-visible, .active) {
            position: absolute;
            width: 1px;
            height: 1px;
            overflow: hidden;
            clip-path: inset(50%);
        }
    }
}
</style>
