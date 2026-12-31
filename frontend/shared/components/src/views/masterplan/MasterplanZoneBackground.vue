<template>
    <!-- The masterplan behind the seats of one zone, at the same scale and turned so the rows are horizontal. (0, 0) is the middle of the front edge. -->
    <svg class="masterplan-zone-background" :class="{ 'upside-down': upsideDown }" width="1" height="1" aria-hidden="true">
        <g :transform="`rotate(${-rotation}) translate(${-zone.x} ${-zone.y})`">
            <g v-for="element of elements" :key="element.id" :transform="`translate(${element.x} ${element.y}) rotate(${element.rotation})`" :opacity="element.type === SeatingMasterplanElementType.Image ? 0.3 : 0.75">
                <MasterplanFigure :element="element" :dark="dark" :view-rotation="-rotation" zoomed-in />
            </g>
            <g v-for="other of others" :key="other.zone.sectionId" :transform="`translate(${other.zone.x} ${other.zone.y}) rotate(${other.zone.rotation})`" opacity="0.18">
                <MasterplanSeats :seating-plan="seatingPlan" :section="other.section" :zone="other.zone" />
            </g>
        </g>

        <path class="area" :transform="upsideDown ? 'rotate(180)' : undefined" :d="toPath(getZoneOutline(zone), 10)" />
        <g v-if="section" :transform="upsideDown ? 'rotate(180)' : undefined">
            <MasterplanTables :section="section" :zone="zone" />
        </g>
        <text v-for="label of labels" :key="label.id" class="label" :x="label.x" :y="label.y">{{ label.text }}</text>

        <g v-for="arrow of arrows" :key="arrow.id" :transform="`translate(${arrow.x} ${arrow.y})`" class="arrow">
            <rect :x="-arrow.width / 2" y="-15" :width="arrow.width" height="30" rx="15" />
            <path d="M0 4.5V-4M-3.5 -0.7 0 -4.2l3.5 3.5" :transform="`translate(${-arrow.width / 2 + 17} 0) rotate(${arrow.angle})`" />
            <text x="9" y="1">{{ arrow.text }}</text>
        </g>

    </svg>
</template>

<script lang="ts" setup>
import type { SeatingMasterplan, SeatingMasterplanZone, SeatingPlan } from '@stamhoofd/structures';
import { SeatingMasterplanElementType } from '@stamhoofd/structures';
import { computed } from 'vue';

import { rotate } from './camera.ts';
import { splitLayers } from './figures.ts';
import { getEdgePoint, getZoneExtent, getZoneOutline, toDegrees, toPath, toRadians } from './geometry.ts';
import MasterplanFigure from './MasterplanFigure.vue';
import MasterplanSeats from './MasterplanSeats.vue';
import MasterplanTables from './MasterplanTables.vue';
import { useDarkMode } from './themeColor.ts';

const props = defineProps<{
    seatingPlan: SeatingPlan;
    masterplan: SeatingMasterplan;
    zone: SeatingMasterplanZone;
    /** With the first row at the bottom, like the zone on the plan */
    upsideDown?: boolean;
}>();

const dark = useDarkMode();
const section = computed(() => props.seatingPlan.sections.find(s => s.id === props.zone.sectionId));
const elements = computed(() => {
    const { background, figures, lights, signs, overlay } = splitLayers(props.masterplan.elements);
    return [...background, ...figures, ...lights, ...signs, ...overlay];
});
const others = computed(() => props.masterplan.zones
    .filter(z => z.sectionId !== props.zone.sectionId)
    .flatMap((zone) => {
        const section = props.seatingPlan.sections.find(s => s.id === zone.sectionId);
        return section ? [{ zone, section }] : [];
    }));

const bounds = computed(() => {
    const { left, right, top, bottom } = getZoneExtent(props.zone);
    const direction = props.upsideDown ? -1 : 1;
    return { width: right - left, height: bottom - top, middle: { x: direction * (left + right) / 2, y: direction * (top + bottom) / 2 } };
});
/** How far this drawing is turned, compared to the plan */
const rotation = computed(() => props.zone.rotation + (props.upsideDown ? 180 : 0));

function toLocal(p: { x: number; y: number }) {
    return rotate({ x: p.x - props.zone.x, y: p.y - props.zone.y }, -toRadians(rotation.value));
}

const labels = computed(() => props.masterplan.elements.filter(e => e.label.length > 0 && !e.landmark && !e.fixed).map(e => ({ id: e.id, text: e.label.toString(), ...toLocal(e) })));

const arrows = computed(() => props.masterplan.elements.filter(e => e.label.length > 0 && e.landmark).map((e) => {
    const p = toLocal(e);
    const { middle } = bounds.value;
    const direction = { x: p.x - middle.x, y: p.y - middle.y };
    const width = e.label.length * 7.6 + 44;
    const edge = getEdgePoint(direction, bounds.value.width / 2 + 70 + width / 2, bounds.value.height / 2 + 66);
    const at = { x: middle.x + edge.x, y: middle.y + edge.y };
    return { id: e.id, text: e.label.toString(), width, ...at, angle: toDegrees(Math.atan2(p.y - at.y, p.x - at.x)) + 90 };
}));
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.masterplan-zone-background {
    position: absolute;
    left: 50%;
    top: 0;

    &.upside-down {
        top: auto;
        bottom: 0;
    }

    overflow: visible;
    pointer-events: none;

    .area {
        fill: $color-primary;
        fill-opacity: 0.07;
        stroke: $color-primary;
        stroke-width: 1.5;
        stroke-dasharray: 6 5;
    }

    text {
        font-size: 13px;
        font-weight: $font-weight-semibold;
        fill: $color-dark-lighter;
        dominant-baseline: middle;
    }

    .label {
        text-anchor: middle;
        font-weight: $font-weight-semibold;
    }

    .arrow {
        > rect {
            fill: $color-background;
            filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.18));
        }

        > path {
            fill: none;
            stroke: $color-dark;
            stroke-width: 1.75;
            stroke-linecap: round;
            stroke-linejoin: round;
        }

        > text {
            text-anchor: middle;
            font-weight: $font-weight-semibold;
            fill: $color-dark;
        }
    }
}
</style>
