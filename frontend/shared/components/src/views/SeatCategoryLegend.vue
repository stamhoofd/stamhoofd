<template>
    <ul v-if="visible" class="seat-category-legend" :class="{ floating }" data-testid="seat-category-legend">
        <li v-for="category of (showCategories ? categories : [])" :key="category.id">
            <span class="color" :class="{ colored: !!category.color }" :style="{ '--color': category.color || undefined }" />
            <span>{{ category.name }}</span>
            <span v-if="category.price !== 0" class="price">{{ formatPriceChange(category.price) }}</span>
        </li>
        <li v-if="showOccupied" data-testid="occupied-legend">
            <span class="occupied" />
            <span>{{ $t('%aiG') }}</span>
        </li>
        <li v-if="showScanned" data-testid="scanned-legend">
            <span class="occupied scanned" />
            <span>{{ $t('%V1') }}</span>
        </li>
        <li v-for="marking of accessibility" :key="marking" data-testid="accessibility-legend">
            <STIcon :name="seatMarkingIcons[marking]" size="small" />
            <span>{{ getSeatMarkingName(marking) }}</span>
        </li>
    </ul>
</template>

<script lang="ts" setup>
import type { SeatingPlan } from '@stamhoofd/structures';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed } from 'vue';

import { getSeatMarkingName, seatMarkingIcons } from './masterplan/masterplanIcons.ts';

const props = withDefaults(defineProps<{
    seatingPlan: SeatingPlan;
    admin?: boolean;
    /**
     * What is charged for a category with the given extra price, when that is not the full price. No price is shown for 0.
     */
    getExtraCost?: (price: number) => number;
    /** On top of the masterplan, in a corner */
    floating?: boolean;
    /** Explains the gray seats that somebody else already has */
    showOccupied?: boolean;
    /** Explains the outline around the seats of scanned tickets */
    showScanned?: boolean;
}>(), {
    admin: false,
    getExtraCost: (price: number) => price,
    floating: false,
    showOccupied: false,
    showScanned: false,
});

const categories = computed(() => {
    const { categories } = props.seatingPlan;
    const usedIds = new Set(props.seatingPlan.sections.flatMap(s => s.rows).flatMap(r => r.seats).filter(s => s.isValidSeat).map(s => s.category));
    const rows = categories
        .filter(c => usedIds.has(c.id) && (props.admin || !c.adminOnly))
        .map(c => ({ id: c.id, name: c.name.toString() || $t('%CL'), price: props.getExtraCost(c.price), color: props.seatingPlan.getCategoryColor(c.id) }));

    // Seats keep the id of a deleted category: they have no color and no extra price
    const hasOtherSeats = [...usedIds].some(id => !categories.some(c => c.id === id));
    if (hasOtherSeats && !rows.some(r => !r.color)) {
        rows.unshift({ id: '', name: $t('%aWo'), price: 0, color: '' });
    }
    return rows;
});

const showCategories = computed(() => categories.value.length > 1 || categories.value.some(c => c.price !== 0));
const accessibility = computed(() => props.seatingPlan.masterplan ? props.seatingPlan.accessibility : []);
const visible = computed(() => showCategories.value || accessibility.value.length > 0 || props.showOccupied || props.showScanned);
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.seat-category-legend {
    // Wraps instead of making the sheet wider than the seating plan
    contain: inline-size;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 20px;
    margin: 0;
    padding: 0 0 10px;
    list-style: none;
    font-size: 14px;
    font-weight: $font-weight-medium;
    line-height: 1.4;
    color: $color-dark;

    // In a box of its own
    &.floating {
        contain: none;
        flex-direction: column;
        gap: 5px;
        padding: 9px 4px 9px 11px;
        font-size: 13px;

        // The width of a phone is needed for the seats, but there is room below them
        @container (max-width: 599px) {
            flex-flow: row wrap;
            gap: 3px 14px;
        }
    }

    > li {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .color {
        flex: none;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background-color: $color-gray-1;

        &.colored {
            @include color-on-background(var(--color), background-color);
        }
    }

    .occupied {
        flex: none;
        width: 11px;
        height: 11px;
        border-radius: 2px 2px 4px 4px;
        background-color: $color-gray-1;

        &.scanned {
            // Like on the plan, where the outline makes it stand out
            background-color: $color-border;
            box-shadow: 0 0 0 1.5px $color-primary;
        }
    }

    .price {
        color: $color-gray-text;
    }
}
</style>
