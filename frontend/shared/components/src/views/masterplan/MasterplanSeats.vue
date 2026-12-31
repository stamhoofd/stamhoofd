<template>
    <MasterplanTables :section="section" :zone="zone" />
    <path v-for="[color, path] of paths" :key="color" :d="path" :fill="color || 'currentColor'" :class="{ 'default-seat': !color }" />
    <path v-for="(seat, index) of accessible" :key="index" :d="seatMarkingDrawings[seat.seat.accessibility!].path" :transform="`translate(${seat.x} ${seat.y}) rotate(${-zone.rotation}) scale(${seat.height * 0.86 / 24}) translate(-12 -12)`" class="seat-marking" />
</template>

<script lang="ts" setup>
import type { SeatingMasterplanZone, SeatingPlan, SeatingPlanSection } from '@stamhoofd/structures';
import { computed } from 'vue';

import { getLocalSeats, getSeatPath } from './geometry.ts';
import { seatMarkingDrawings } from './masterplanIcons.ts';
import MasterplanTables from './MasterplanTables.vue';

// The seats of a zone around the middle of its front row. One path per color: hundreds of elements are slow to move.
const props = defineProps<{
    seatingPlan: SeatingPlan;
    section: SeatingPlanSection;
    zone: SeatingMasterplanZone;
}>();

const paths = computed(() => {
    const paths = new Map<string, string>();
    for (const local of getLocalSeats(props.section, props.zone)) {
        const color = props.seatingPlan.getSeatColor(local.seat) || '';
        paths.set(color, (paths.get(color) ?? '') + getSeatPath(local));
    }
    return paths;
});

const accessible = computed(() => getLocalSeats(props.section, props.zone).filter(s => s.seat.accessibility));
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

// Like customers see seats without a category color
.default-seat {
    color: $color-gray-text;
}

.seat-marking {
    fill: $color-background;
}
</style>
