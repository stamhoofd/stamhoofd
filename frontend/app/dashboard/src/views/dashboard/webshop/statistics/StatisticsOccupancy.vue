<template>
    <span v-tooltip="occupancy.text" class="statistics-occupancy">
        <STProgressPercentage :progress="occupancy.share" :label="occupancy.text" :color="color" checkmark />
    </span>
</template>

<script lang="ts" setup>
import STProgressPercentage from '@stamhoofd/ui/feedback/STProgressPercentage.vue';
import { computed } from 'vue';
import type { Occupancy } from './statisticsStock';

/** How much of the stock is sold, next to a name or before a text. The color shows how full it is. Hovering it shows the numbers. */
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
    // Easier to hover
    padding: 5px;
    margin: -5px;
}
</style>
