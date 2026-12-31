<template>
    <g :transform="`matrix(${getFigureMatrix(element).join(' ')} 0 0)`">
        <image v-if="element.type === SeatingMasterplanElementType.Image" :href="element.image?.getPathForSize(2000, undefined)" :x="-element.width / 2" :y="-element.height / 2" :width="element.width" :height="element.height" preserveAspectRatio="none" :class="{ inverted: dark && element.invertInDarkMode }" />
        <g v-else-if="isSign(element)" class="masterplan-sign" :transform="`rotate(${getUprightAngle(element, viewRotation)}) scale(${zoomedIn ? getSignScale(element, scale, 24 / element.height) : 1})`">
            <!-- Easier to click than only the letters or lines -->
            <path :d="path" :fill="isFilled(element) ? color : 'transparent'" />
            <text v-if="element.type === SeatingMasterplanElementType.Text" class="sign-text" :style="{ fontSize: getFontSize(element) + 'px', fill: getSignColor(element, color) }">
                {{ element.label }}
            </text>
            <svg v-else-if="element.svg" :x="-iconSize / 2" :y="-iconSize / 2" :width="iconSize" :height="iconSize" :style="{ color: getSignColor(element, color) }">
                <STSvgIcon :svg="element.svg" />
            </svg>
        </g>
        <MasterplanShowLights v-else-if="element.type === SeatingMasterplanElementType.ShowLights" :element="element" :dark="dark" :animated="animated" />
        <path v-else-if="element.type !== SeatingMasterplanElementType.Text && isFilled(element)" :d="path" :fill="color" />
        <template v-else-if="element.type !== SeatingMasterplanElementType.Text">
            <!-- Easier to click than a thin line -->
            <rect v-if="element.type === SeatingMasterplanElementType.Stairs" :x="-element.width / 2" :y="-element.height / 2" :width="element.width" :height="element.height" fill="transparent" />
            <path v-else :d="path" fill="none" stroke="transparent" :stroke-width="lineWidth + 12 / scale" />
            <path :d="path" fill="none" :stroke="color" :stroke-width="lineWidth" stroke-linejoin="round" stroke-linecap="round" />
        </template>
    </g>
</template>

<script lang="ts" setup>
import type { SeatingMasterplanElement } from '@stamhoofd/structures';
import { SeatingMasterplanElementType } from '@stamhoofd/structures';
import STSvgIcon from '@stamhoofd/ui/typography/STSvgIcon.vue';
import { computed } from 'vue';

import { getFigureMatrix, getFigurePath, getFontSize, getIconShare, getLineWidth, getSignColor, getSignScale, getUprightAngle, isFilled, isSign } from './figures.ts';
import MasterplanShowLights from './MasterplanShowLights.vue';
import { getElementColor } from './themeColor.ts';

const props = withDefaults(defineProps<{
    element: SeatingMasterplanElement;
    /** How far the plan is zoomed in */
    scale?: number;
    dark: boolean;
    /** How far the whole plan is turned, in degrees */
    viewRotation?: number;
    /** Close to the seats: texts and icons that do not scale are as small as in the overview */
    zoomedIn?: boolean;
    /** The beams of show lights move */
    animated?: boolean;
}>(), { scale: 1, viewRotation: 0 });

const path = computed(() => getFigurePath(props.element));
const iconSize = computed(() => props.element.height * getIconShare(props.element));
const color = computed(() => getElementColor(props.element, props.dark));
const lineWidth = computed(() => getLineWidth(props.element, props.scale));
</script>

<style lang="scss">
// Swaps light and dark, and keeps the colors. The white of the drawing gets the color of the page.
image.inverted {
    filter: invert(1) hue-rotate(180deg);
    mix-blend-mode: screen;
}

// Important, because the editor has an outline and a fixed size for the texts that stand on top of the plan
.sign-text {
    font-weight: 600 !important;
    text-anchor: middle;
    dominant-baseline: central !important;
    stroke: none !important;
}
</style>
