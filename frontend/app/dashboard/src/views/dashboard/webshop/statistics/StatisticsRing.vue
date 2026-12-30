<template>
    <span class="statistics-ring" role="img" :aria-label="label" :data-color="color" :data-almost-full="progress >= 0.75 ? '' : undefined" :data-empty="progress <= 0 ? '' : undefined" :style="{ '--start': `${ends * 180}deg` }">
        <STProgressRing :radius="radius" :stroke="stroke" :progress="length" />
        <span class="percentage">{{ formatShare(progress) }}</span>
    </span>
</template>

<script lang="ts" setup>
import STProgressRing from '@stamhoofd/ui/feedback/STProgressRing.vue';
import { computed } from 'vue';
import { formatShare } from './webshopStatistics';

/** A small ring with its percentage. It is filled for exactly the part it stands for, including the round ends of the line. */
const props = withDefaults(defineProps<{
    /** From 0 to 1. */
    progress: number;
    /** What the ring shows, for screen readers. */
    label: string;
    color?: 'primary' | 'success' | 'warning' | 'error';
}>(), {
    color: 'primary',
});

const radius = 6;
const stroke = 2;
// Both round ends together, as a part of the circle. They stick out of the line, so the line itself is that much shorter.
const ends = computed(() => props.progress >= 1 ? 0 : stroke / (2 * Math.PI * (radius - stroke)));
// Never zero, because then there are no round ends either
const length = computed(() => Math.min(1, Math.max(0.001, props.progress - ends.value)));
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.statistics-ring {
    display: flex;
    align-items: center;
    gap: 4px;
    @include color-on-background($color-primary);

    // The first round end starts at the top, instead of the line
    :deep(.st-progress-ring > .bar) {
        transform: rotate(calc(-90deg + var(--start)));
        stroke: currentcolor;
    }

    &[data-empty] :deep(.st-progress-ring > .bar) {
        visibility: hidden;
    }

    :deep(.st-progress-ring > .track) {
        stroke: $color-border;
    }

    // The opening is easier to see without a color behind it
    &[data-almost-full] :deep(.st-progress-ring > .track) {
        stroke: transparent;
    }

    &[data-color='success'] {
        @include color-on-background($color-success);
    }

    &[data-color='warning'] {
        @include color-on-background($color-warning);
    }

    &[data-color='error'] {
        @include color-on-background($color-error);
    }
}

.percentage {
    // Not the color of the ring
    color: $color-dark;
    font-size: 12px;
    font-weight: $font-weight-semibold;
    line-height: 1.5;
    white-space: nowrap;
}
</style>
