<template>
    <span class="st-progress-percentage" role="img" :aria-label="label">
        <STIcon v-if="checkmark && progress >= 1" name="success" variant="success" class="checkmark" />
        <template v-else>
            <STProgressRing :radius="6" :stroke="2" :progress="progress" :color="color" :track="progress >= 0.75 ? 'none' : 'light'" exact />
            <span class="percentage">{{ formatProgress(progress) }}</span>
        </template>
    </span>
</template>

<script lang="ts" setup>
import STIcon from '../typography/STIcon.vue';
import { formatProgress } from './formatProgress.ts';
import STProgressRing from './STProgressRing.vue';

withDefaults(defineProps<{
    /** From 0 to 1. */
    progress: number;
    /** What the ring shows, for screen readers, such as “80% verkocht”. */
    label: string;
    color?: 'primary' | 'success' | 'warning' | 'error';
    /** Shows a checkmark instead of the ring and the percentage when everything is done. */
    checkmark?: boolean;
}>(), {
    color: 'primary',
    checkmark: false,
});
</script>

<style lang="scss" scoped>
@use '@stamhoofd/scss/base/variables' as *;

.st-progress-percentage {
    display: inline-flex;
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

// The circle of the icon is as large as the ring: 12 px, in an icon with 1.2 px around it
.checkmark {
    --st-icon-size: 14.4px;

    margin: -1.2px;
}
</style>
