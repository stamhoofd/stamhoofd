<template>
    <svg
        ref="ring"
        class="st-progress-ring"
        aria-hidden="true"
        :data-loading="cachedLoading ? '' : undefined"
        :height="radius * 2"
        :width="radius * 2"
        :style="{ 'borderWidth': borderWidth + 'px', '--circle-circumference': circumference.toFixed(4) + 'px', 'opacity': opacity.toFixed(2) }"
    >
        <circle
            class="track"
            fill="transparent"
            :stroke-width="stroke"
            :r="normalizedRadius"
            :cx="radius"
            :cy="radius"
        />
        <circle
            ref="bar"
            class="bar"
            fill="transparent"
            :stroke-dasharray="circumference + ' ' + circumference"
            :style="{ strokeDashoffset }"
            :stroke-width="stroke"
            :r="normalizedRadius"
            :cx="radius"
            :cy="radius"
        />
    </svg>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';

const props = withDefaults(defineProps<{
    /** Half the width and height of the ring in pixels, without the border. */
    radius: number;
    /** Width of the line in pixels. */
    stroke: number;
    /** From 0 to 1. */
    progress?: number;
    /** Transparent space around the ring in pixels, such as the ring in the background color in the corner of an STThumbnail. */
    borderWidth?: number;
    /** Spins while the progress is not known yet, and then continues smoothly to the progress. */
    loading?: boolean;
    /** Fades to this opacity, e.g. to 0 when the progress is complete. The ring keeps its space. */
    opacity?: number;
}>(), {
    progress: 0,
    borderWidth: 0,
    loading: false,
    opacity: 1,
});

const ring = useTemplateRef<SVGSVGElement>('ring');
const bar = useTemplateRef<SVGCircleElement>('bar');
const normalizedRadius = computed(() => props.radius - props.stroke);
const circumference = computed(() => normalizedRadius.value * 2 * Math.PI);

/** Follows the loading prop, but only after the current position of the animation has been taken over. */
const cachedLoading = ref(props.loading);
const lockedDashoffset = ref<string | undefined>(undefined);
const strokeDashoffset = computed(() => cachedLoading.value ? lockedDashoffset.value : circumference.value - (props.progress * circumference.value));

let timer: ReturnType<typeof setTimeout> | undefined;

watch(() => props.loading, (loading) => {
    if (loading === cachedLoading.value) {
        return;
    }
    if (!ring.value || !bar.value) {
        cachedLoading.value = loading;
        return;
    }
    if (loading) {
        startLoading(ring.value, bar.value);
    } else {
        stopLoading(ring.value, bar.value);
    }
});

/** First moves the bar to the start of the animation, then spins. */
function startLoading(svg: SVGSVGElement, circle: SVGCircleElement) {
    lockedDashoffset.value = 'calc(var(--circle-circumference, 30px) * 0.9)';
    cachedLoading.value = true;
    circle.style.animation = 'none';
    svg.style.animation = 'none';

    clearTimeout(timer);
    timer = setTimeout(() => {
        circle.style.animation = '';
        svg.style.animation = '';
        lockedDashoffset.value = undefined;
    }, 400);
}

/** Freezes the ring where the animation is, then moves from there to the progress. */
function stopLoading(svg: SVGSVGElement, circle: SVGCircleElement) {
    const transform = getComputedStyle(svg).transform;
    const dashoffset = getComputedStyle(circle).strokeDashoffset;

    circle.style.transition = 'stroke 0.35s';
    circle.style.strokeDashoffset = dashoffset;
    circle.style.animation = 'none';
    svg.style.transition = 'opacity 0.35s 0.35s';
    svg.style.transform = transform;
    svg.style.animation = 'none';
    lockedDashoffset.value = dashoffset;

    // Force a reflow, so the browser starts from this position
    svg.getBoundingClientRect();
    clearTimeout(timer);
    timer = setTimeout(() => {
        circle.style.transition = '';
        circle.style.strokeDashoffset = '';
        circle.style.animation = '';
        svg.style.transition = '';
        svg.style.transform = '';
        svg.style.animation = '';
        lockedDashoffset.value = undefined;
        // Loading can have started again in the meantime
        cachedLoading.value = props.loading;
    }, 0);
}
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-progress-ring {
    border: 0 solid transparent;
    transition: transform 0.35s, opacity 0.35s 0.35s;

    > circle {
        transition: stroke-dashoffset 0.35s, stroke 0.35s;
        transform: rotate(-90deg);
        transform-origin: 50% 50%;
        stroke-linecap: round;
    }

    > .track {
        stroke: var(--color-gray-2, red);
    }

    > .bar {
        @include color-on-background($color-primary, stroke);
    }

    &[data-loading] {
        animation: st-progress-ring-spin 2s infinite;

        > .bar {
            animation: st-progress-ring-bar 4s infinite;
        }
    }
}

@keyframes st-progress-ring-spin {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
}

@keyframes st-progress-ring-bar {
    0% { stroke-dashoffset: calc(var(--circle-circumference, 30px) * 0.9); }
    50% { stroke-dashoffset: calc(var(--circle-circumference, 30px) * 0.4); }
    100% { stroke-dashoffset: calc(var(--circle-circumference, 30px) * 0.9); }
}
</style>
