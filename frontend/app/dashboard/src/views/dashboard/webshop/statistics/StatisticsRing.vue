<template>
    <span class="statistics-ring" role="img" :aria-label="label">
        <STProgressRing :radius="6" :stroke="2" :progress="progress" :color="color" :track="progress >= 0.75 ? 'none' : 'light'" exact />
        <span class="percentage">{{ formatShare(progress) }}</span>
    </span>
</template>

<script lang="ts" setup>
import STProgressRing from '@stamhoofd/ui/feedback/STProgressRing.vue';
import { formatShare } from './webshopStatistics';

/** A small ring with its percentage. */
withDefaults(defineProps<{
    /** From 0 to 1. */
    progress: number;
    /** What the ring shows, for screen readers. */
    label: string;
    color?: 'primary' | 'success' | 'warning' | 'error';
}>(), {
    color: 'primary',
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.statistics-ring {
    display: flex;
    align-items: center;
    gap: 4px;
}

.percentage {
    color: $color-dark;
    font-size: 12px;
    font-weight: $font-weight-semibold;
    line-height: 1.5;
    white-space: nowrap;
}
</style>
