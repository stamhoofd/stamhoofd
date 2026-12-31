<template>
    <g ref="root" :transform="`translate(0 ${-element.height / 2})`">
        <linearGradient :id="gradientId" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" :y2="element.height">
            <stop v-for="{ offset, color } of colors" :key="offset" :offset="offset" :stop-color="color" />
        </linearGradient>
        <!-- Only the part at the lamps can be clicked, so the stage below the beams can be selected too -->
        <rect :x="-element.width / 2" :width="element.width" :height="element.height * 0.4" fill="transparent" />
        <path v-for="(beam, index) of beams" :key="index" class="masterplan-beam" :d="path" :fill="`url(#${gradientId})`" :transform="`matrix(1 0 ${beam.slope} 1 ${beam.x} 0)`" />
    </g>
</template>

<script lang="ts" setup>
import type { SeatingMasterplanElement } from '@stamhoofd/structures';
import { computed, shallowRef, useId, useTemplateRef } from 'vue';

import { getBeamColors, getBeamPath, getBeams } from './showLights.ts';
import { useShowLights } from './useShowLights.ts';

const props = defineProps<{
    element: SeatingMasterplanElement;
    dark: boolean;
    animated?: boolean;
}>();

const root = useTemplateRef<SVGGElement>('root');
const gradientId = useId();
const seconds = shallowRef(0);
const path = computed(() => getBeamPath(props.element));
const colors = computed(() => getBeamColors(props.element.color, props.dark));
const beams = computed(() => getBeams(props.element, seconds.value));

useShowLights(() => root.value?.ownerSVGElement, () => props.animated, value => seconds.value = value);
</script>

<style lang="scss">
.masterplan-beam {
    pointer-events: none;
}
</style>
