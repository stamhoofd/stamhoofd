<template>
    <span v-tooltip="occupancy.text" class="statistics-occupancy">
        <span v-if="occupancy.share >= 1" class="ring sold-out">
            <STIcon name="success" variant="success" :label="occupancy.text" />
        </span>
        <StatisticsRing v-else class="ring" :progress="occupancy.share" :label="occupancy.text" :color="color" />
    </span>
</template>

<script lang="ts" setup>
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import { computed } from 'vue';
import StatisticsRing from './StatisticsRing.vue';
import type { Occupancy } from './webshopStatistics';

/**
 * A small ring with how much of the stock is sold, next to a name or before a text. The color shows how full it is,
 * and a checkmark that everything is sold. Hovering it shows the numbers.
 */
const props = defineProps<{
    occupancy: Occupancy;
}>();

const color = computed(() => {
    const share = props.occupancy.share;
    return share >= 0.8 ? 'success' : share >= 0.5 ? 'warning' : 'error';
});
</script>

<style lang="scss" scoped>
.statistics-occupancy {
    display: inline-flex;
    align-items: center;
}

.ring {
    // Easier to hover
    padding: 5px;
    margin: -5px;
}

// The circle of the icon is as large as the ring: 12 px, in an icon with 1.2 px around it
.sold-out {
    --st-icon-size: 14.4px;

    display: flex;
    margin: -6.2px;
}
</style>
