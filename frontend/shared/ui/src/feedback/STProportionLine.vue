<template>
    <div class="st-proportion-line" aria-hidden="true">
        <span v-for="item of segments" :key="item.key" class="segment" :data-variant="item.variant" :style="{ flexGrow: item.value }" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ProportionBarItem } from './ProportionBarItem.ts';

/** Only the bar of an STProportionBar. Hidden for screen readers: the text next to it says the same. */
const props = defineProps<{
    /** The parts of the bar, from left to right. The bar stays gray while their total is zero. */
    items: Pick<ProportionBarItem, 'key' | 'value' | 'variant'>[];
}>();

const segments = computed(() => props.items.filter(item => item.value > 0));
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '../typography/status-colors.scss' as *;

.st-proportion-line {
    display: flex;
    gap: 2px;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;

    &:empty {
        background: $color-background-shade-darker;
    }
}

.segment {
    flex: 1 1 0;
    // A small part of a large total stays visible
    min-width: 4px;
    border-radius: 1.5px;
    background: $color-gray-1;

    &[data-variant='success'] {
        background: $color-success;
    }

    &[data-variant='warning'] {
        background: $color-status-warning;
    }

    &[data-variant='error'] {
        background: $color-error;
    }
}
</style>
