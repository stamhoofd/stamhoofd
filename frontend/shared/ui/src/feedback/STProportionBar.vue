<template>
    <STCard :selectable="selectable" @click="emit('click', $event)">
        <template v-if="selectable" #title>
            <span class="headline"><strong class="value">{{ value }}</strong> {{ title }}</span>
        </template>
        <div class="st-proportion-bar">
            <p v-if="!selectable" class="headline">
                <strong class="value">{{ value }}</strong> {{ title }}
            </p>
            <!-- The legend says the same in text -->
            <STProportionLine class="line" :items="items" />
            <ul class="legend">
                <li v-for="item of items" :key="item.key" class="item">
                    <span class="dot" :data-variant="item.variant" />
                    <span>{{ item.value }} {{ item.label }}</span>
                </li>
            </ul>
        </div>
    </STCard>
</template>

<script setup lang="ts">
import STCard from '../layout/STCard.vue';
import type { ProportionBarItem } from './ProportionBarItem.ts';
import STProportionLine from './STProportionLine.vue';

defineProps<{
    /** The large number at the start of the headline. */
    value: number | string;
    /** Translated text after the large number, such as "van de 12 keer aanwezig". */
    title: string;
    /** The parts of the bar, from left to right. The bar stays gray while their total is zero. */
    items: ProportionBarItem[];
    /** The whole bar is one button with an arrow, to open the details. */
    selectable?: boolean;
}>();

const emit = defineEmits<{
    click: [event: MouseEvent];
}>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;
@use '../typography/status-colors.scss' as *;

.headline {
    margin: 0;
    color: $color-gray-text;
    font-size: 15px;
    font-weight: $font-weight-default;

    > .value {
        margin-right: 2px;
        color: $color-dark;
        font-size: 30px;
        font-weight: $font-weight-bold;
        line-height: 1;
    }
}

.line {
    margin-top: 14px;
}

.legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    margin: 12px 0 0;
    padding: 0;
    color: $color-gray-text;
    font-size: 13px;
    list-style: none;
}

.item {
    display: flex;
    align-items: center;
    gap: 7px;
}

.dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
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
