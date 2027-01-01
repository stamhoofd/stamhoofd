<template>
    <div class="order">
        <div class="heading">
            <div><strong>{{ order.name }}</strong> <span v-if="show.id">#{{ order.id }}</span></div>
            <span v-if="show.due && order.due" class="due"><span class="icon warning tiny" />{{ order.due === order.amount ? $t('Niet betaald') : $t('Nog') + ' ' + Formatter.price(order.due, { removeZeroDecimals: false }) }}</span>
            <strong v-if="show.amount">{{ Formatter.price(order.amount, { removeZeroDecimals: false }) }}</strong>
        </div>
        <div v-if="show.items">
            <div v-for="item of order.items.slice(0, 3)" :key="item">
                {{ item }}
            </div>
            <div v-if="order.items.length > 3" class="extra">
                + {{ order.items.length - 3 }} {{ order.items.length === 4 ? $t('ander artikel') : $t('andere artikels') }}
            </div>
        </div>
        <div v-if="show.note && order.note" class="note">
            <span class="icon feedback-line tiny" /> {{ order.note }}
        </div>
        <div v-if="show.status || show.time || show.place || show.payment || show.email || show.phone || show.date" class="labels">
            <TableListLabel v-if="show.status" :icon="order.status.icon" :color="order.status.iconColor" :value="order.status.name" />
            <TableListLabel v-if="show.time" icon="date-time" :value="order.time" />
            <TableListLabel v-if="show.place" icon="location" :value="order.place" />
            <TableListLabel v-if="show.payment" icon="card" :value="paymentMethod(order)" />
            <TableListLabel v-if="show.email" icon="email" :value="'gast' + order.id + '@example.org'" />
            <TableListLabel v-if="show.phone" icon="smartphone" value="+1 202 555 0147" />
            <TableListLabel v-if="show.date" icon="calendar" value="vr 13 dec" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { Formatter } from '@stamhoofd/utility';
import { paymentMethod } from './orders';
import type { PreviewOrder, Settings } from './orders';
import TableListLabel from './TableListLabel.vue';

defineProps<{ order: PreviewOrder; show: Settings['list'] }>();
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.order {
    display: grid;
    gap: 3px;
    border-top: 1px solid transparent;
    padding: 12px 0 13px;
    color: $color-gray-text;
    font-weight: 500;
    font-size: 13px;
    line-height: 1.5;
    min-width: 0;
}

.heading {
    display: flex;
    gap: 12px;
    line-height: 1.4;
    align-items: baseline;

    > div {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: $color-gray-1;

        span {
            margin-left: 4px;
        }
    }

    strong {
        color: $color-dark;
        font-size: 14px;
        font-weight: 600;

        &:last-child:not(:first-child) {
            min-width: 70px;
            text-align: right;
            white-space: nowrap;
        }
    }

    .due {
        align-self: center;
        .icon {
            color: $color-warning;
        }
        display: inline-flex;
        gap: 4px;
        align-items: center;
        white-space: nowrap;
    }
}

.extra {
    color: $color-gray-1;
}

.note {
    display: flex;
    gap: 6px;
    padding-top: 4px;

    .icon {
        color: $color-gray-1;
        margin-top: 2px;
    }
}

.labels {
    padding-top: 6px;
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
}
</style>
