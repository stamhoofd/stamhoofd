<template>
    <svg class="zone-seats-preview" :viewBox="viewBox" role="img" :aria-label="$t('%ae5')">
        <g :transform="upsideDown ? 'rotate(180)' : undefined">
            <MasterplanTables :section="section" :zone="enlarged" />
        </g>
        <template v-if="!small && !isFullCircle(zone)">
            <text v-for="(label, index) of rowLabels" :key="'row-' + index" :x="label.x" :y="label.y" class="row" :style="{ fontSize: rowFontSize + 'px' }">{{ label.text }}</text>
        </template>
        <g v-for="(seat, index) of seats" :key="index">
            <path :d="getSeatPath(seat)" class="preview-seat" />
            <text v-if="numbers" :x="seat.x" :y="seat.y + 1" :style="{ fontSize: numberFontSize * getNumberScale(seat.seat.label) + 'px' }">{{ seat.seat.label }}</text>
        </g>
    </svg>
</template>

<script lang="ts" setup>
import { getLocalSeats, getNormalScale, getNumberScale, getPlace, getRowEnds, getSeatPath, scaleZone } from '@stamhoofd/components/views/masterplan/geometry.ts';
import MasterplanTables from '@stamhoofd/components/views/masterplan/MasterplanTables.vue';
import type { SeatingMasterplanZone, SeatingPlanSection } from '@stamhoofd/structures';
import { isFullCircle } from '@stamhoofd/structures';
import { computed } from 'vue';

const props = defineProps<{
    section: SeatingPlanSection;
    zone: SeatingMasterplanZone;
    /** Only the shape, without numbers */
    small?: boolean;
    /** Shows the number on every seat */
    numbers?: boolean;
    /** With the first row at the bottom, like the zone on the plan */
    upsideDown?: boolean;
}>();

const direction = computed(() => props.upsideDown ? -1 : 1);
const enlarged = computed(() => scaleZone(props.zone, getNormalScale(props.section, props.zone)));
const seats = computed(() => getLocalSeats(props.section, enlarged.value).map(s => ({ ...s, x: direction.value * s.x, y: direction.value * s.y, angle: s.angle + (props.upsideDown ? Math.PI : 0) })));

const rowLabels = computed(() => [...getRowEnds(props.section, enlarged.value)].flatMap(([row, { left, right }]) => ([[left, -1], [right, 1]] as const).map(([end, side]) => {
    const { x, y } = getPlace({ x: end.x + side * 20, y: end.y }, enlarged.value);
    return { x: direction.value * x, y: direction.value * y, text: row.label };
})));

/** The letters stay readable when a wide zone becomes smaller */
const textScale = computed(() => Math.max(1, Number(viewBox.value.split(' ')[2]) / 500));
const rowFontSize = computed(() => Math.min(28, 14 * textScale.value));
const numberFontSize = computed(() => Math.min(17, 12 * textScale.value));

const viewBox = computed(() => {
    const margin = props.small ? 20 : 34;
    const xs = [...seats.value, ...rowLabels.value].map(p => p.x);
    const ys = [...seats.value, ...rowLabels.value].map(p => p.y);
    const [left, right] = [Math.min(...xs) - margin, Math.max(...xs) + margin];
    const [top, bottom] = [Math.min(...ys) - margin, Math.max(...ys) + margin];
    // The seats of a small zone are not larger than on the plan
    const width = props.small ? right - left : Math.max(400, right - left);
    return `${(left + right - width) / 2} ${top} ${width} ${bottom - top}`;
});
</script>

<style lang="scss">
@use '@stamhoofd/scss/base/variables.scss' as *;

.zone-seats-preview {
    display: block;
    width: 100%;
    height: 100%;

    .preview-seat {
        fill: $color-background;
        stroke: $color-border;
        stroke-width: 1;
        vector-effect: non-scaling-stroke;
    }

    text {
        font-size: 12px;
        font-weight: $font-weight-semibold;
        fill: $color-dark;
        text-anchor: middle;
        dominant-baseline: middle;

        &.row {
            fill: $color-gray-text;
        }
    }
}
</style>
