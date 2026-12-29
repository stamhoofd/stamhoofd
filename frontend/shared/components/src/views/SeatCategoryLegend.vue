<template>
    <ul v-if="visible" class="seat-category-legend" data-testid="seat-category-legend">
        <li v-for="category of categories" :key="category.id">
            <span class="color" :class="{ colored: !!category.color }" :style="{ '--color': category.color || undefined }" />
            <span>{{ category.name }}</span>
            <span v-if="category.price !== 0" class="price">{{ formatPriceChange(category.price) }}</span>
        </li>
    </ul>
</template>

<script lang="ts" setup>
import type { SeatingPlan } from '@stamhoofd/structures';
import { computed } from 'vue';

const props = withDefaults(defineProps<{
    seatingPlan: SeatingPlan;
    admin?: boolean;
    /**
     * What is charged for a category with the given extra price, when that is not the full price. No price is shown for 0.
     */
    getExtraCost?: (price: number) => number;
}>(), {
    admin: false,
    getExtraCost: (price: number) => price,
});

const categories = computed(() => {
    const { categories } = props.seatingPlan;
    const usedIds = new Set(props.seatingPlan.sections.flatMap(s => s.rows).flatMap(r => r.seats).filter(s => s.isValidSeat).map(s => s.category));
    const rows = categories
        .filter(c => usedIds.has(c.id) && (props.admin || !c.adminOnly))
        .map(c => ({ id: c.id, name: c.name || $t('%CL'), price: props.getExtraCost(c.price), color: props.seatingPlan.getCategoryColor(c.id) }));

    // Seats keep the id of a deleted category: they have no color and no extra price
    const hasOtherSeats = [...usedIds].some(id => !categories.some(c => c.id === id));
    if (hasOtherSeats && !rows.some(r => !r.color)) {
        rows.unshift({ id: '', name: $t('%aWo'), price: 0, color: '' });
    }
    return rows;
});

const visible = computed(() => categories.value.length > 1 || categories.value.some(c => c.price !== 0));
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

    .price {
        color: $color-gray-text;
    }
}
</style>
