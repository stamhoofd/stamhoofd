<template>
    <div class="order">
        <div class="heading">
            <div><strong>{{ order.name }}</strong> <span v-if="show.id">#{{ order.id }}</span></div>
            <span v-if="show.due && order.due" class="due"><span class="icon warning tiny red" />{{ order.due === order.amount ? $t('Niet betaald') : $t('Nog') + ' ' + Formatter.price(order.due, { removeZeroDecimals: false }) }}</span>
            <strong v-if="show.amount">{{ Formatter.price(order.amount, { removeZeroDecimals: false }) }}</strong>
        </div>
        <div v-if="show.items">
            <div v-for="item of order.items.slice(0, 3)" :key="item">
                {{ item }}
            </div>
            <div v-if="order.items.length > 3">
                + {{ order.items.length - 3 }} {{ $t('andere artikels') }}
            </div>
        </div>
        <div v-if="show.note && order.note">
            <span class="icon info-text tiny" /> {{ order.note }}
        </div>
        <div v-if="show.status || show.time || show.place" class="labels">
            <TableListLabel v-if="show.status" :icon="order.status.icon" :color="order.status.iconColor" :value="order.status.name" />
            <TableListLabel v-if="show.time" icon="date-time" :value="order.time" />
            <TableListLabel v-if="show.place" icon="location" :value="order.place" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { Formatter } from '@stamhoofd/utility';
import type { PreviewOrder, Visibility } from './orders';
import TableListLabel from './TableListLabel.vue';

defineProps<{ order: PreviewOrder; show: Visibility }>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.order {
    display: grid;
    gap: 5px;
    color: $color-gray-4;
    font-size: 13px;
    line-height: 18px;
    min-width: 0;
}

.heading {
    display: flex;
    gap: 8px;
    align-items: baseline;

    > div {
        flex: 1;
    }

    strong {
        color: $color-dark;
        font-size: 14px;
        font-weight: 600;

        &:last-child:not(:first-child) {
            white-space: nowrap;
        }
    }

    .due {
        display: inline-flex;
        gap: 4px;
        align-items: center;
        white-space: nowrap;
    }
}

.labels {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
}
</style>
