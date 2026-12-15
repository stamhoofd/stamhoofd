<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <PaymentView v-if="loadedPayment" :payment="loadedPayment" />
    </LoadingViewTransition>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { Payment } from '@stamhoofd/structures';
import { PaymentGeneral } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { ref } from 'vue';
import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import { ErrorBox } from '../errors/ErrorBox';
import { useErrors } from '../errors/useErrors';
import { useContext } from '#hooks/useContext.ts';
import PaymentView from './PaymentView.vue';

const props = defineProps<{
    payment: Payment;
}>();

const context = useContext();
const errors = useErrors();
const owner = useRequestOwner();
const loadedPayment = ref(null) as Ref<PaymentGeneral | null>;
load().catch(reportCaughtException('browser.components.async_payment_view'));

async function load() {
    try {
        if (props.payment instanceof PaymentGeneral) {
            loadedPayment.value = props.payment;
            return;
        }

        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/payments/${props.payment.id}`,
            decoder: PaymentGeneral as Decoder<PaymentGeneral>,
            owner,
            shouldRetry: true,
        });
        props.payment.deepSet(response.data);
        loadedPayment.value = response.data;
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

</script>
