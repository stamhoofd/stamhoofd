<template>
    <STListItem :selectable="true" :class="'right-stack ' +payment.theme" @click="navigate(Route)">
        <template #left>
            <STThumbnail v-bind="getPaymentThumbnail(payment)" size="large" />
        </template>

        <p v-if="payment.type !== PaymentType.Payment && payment.method !== PaymentMethod.Unknown" class="style-title-prefix-list">
            <span>{{ PaymentTypeHelper.getName(payment.type) }}</span>
        </p>

        <h3 class="style-title-list">
            {{ payment.title }}
        </h3>

        <p v-if="payment instanceof PaymentGeneral && payment.getShortDescription()" class="style-description-small">
            {{ payment.getShortDescription() }}
        </p>

        <p v-if="!payment.paidAt || formatDate(payment.createdAt) !== formatDate(payment.paidAt)" class="style-description-small">
            {{ $t('%hq', {date: formatDate(payment.createdAt)}) }}
        </p>
        <p v-if="payment.paidAt" class="style-description-small">
            {{ $t('%hr', {date: formatDate(payment.paidAt)}) }}
        </p>
        <p v-if="payment.price && price !== null && price !== payment.price" class="style-description-small">
            {{ $t('%hs', {price: formatPrice(payment.price)}) }}
        </p>
        <p v-if="showInvoiceStatus && payment.invoiceId" class="style-description-small">
            {{ $t('%1JO') }}
        </p>
        <p v-else-if="showInvoiceStatus" class="style-description-small">
            {{ $t('%1JB') }}
        </p>

        <template #right>
            <span class="style-price-base" :class="{negative: (price ?? payment.price) < 0}">{{ formatPrice(price ?? payment.price) }}</span>
            <span class="icon arrow-right-small gray" />
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import { defineRoute, useNavigate } from '@stamhoofd/browser-navigation';
import type { Payment } from '@stamhoofd/structures';
import { PaymentGeneral, PaymentMethod, PaymentType, PaymentTypeHelper } from '@stamhoofd/structures';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

import { getPaymentThumbnail } from '../paymentIcons.ts';
import { usePaymentViewLoaders } from '../paymentViewLoaders';

const props = withDefaults(
    defineProps<{
        payment: PaymentGeneral | Payment;
        price?: number | null;
        payments?: (PaymentGeneral | Payment)[];
        showInvoiceStatus?: boolean;
    }>(), {
        payments: () => [],
        price: null,
        showInvoiceStatus: false,
    },
);

const navigate = useNavigate();
const paymentViewLoaders = usePaymentViewLoaders();

const Route = defineRoute({
    url: props.payment.id,
    show: true,
    // eslint-disable-next-line stamhoofd/async-route-components -- Keep the injected import loader intact for chunk retries.
    component: paymentViewLoaders.asyncPayment,
    defaultProperties() {
        return {
            payment: props.payment,
            getNext: (payment: PaymentGeneral | Payment) => {
                const index = props.payments.findIndex(p => p.id === payment.id);
                if (index === -1 || index === props.payments.length - 1) {
                    return null;
                }
                return props.payments[index + 1];
            },
            getPrevious: (payment: PaymentGeneral | Payment) => {
                const index = props.payments.findIndex(p => p.id === payment.id);
                if (index === -1 || index === 0) {
                    return null;
                }
                return props.payments[index - 1];
            },
        };
    },
});

</script>
