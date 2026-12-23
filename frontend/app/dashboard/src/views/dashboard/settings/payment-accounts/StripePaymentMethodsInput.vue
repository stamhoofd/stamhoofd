<template>
    <STList>
        <STCheckboxListItem
            v-for="method of StripePaymentMethodHelper.methods"
            :key="method"
            :model-value="StripePaymentMethodHelper.isRequired(method) || model.includes(method)"
            :title="PaymentMethodHelper.getNameCapitalized(method)"
            :description="getDescription(method)"
            :disabled="StripePaymentMethodHelper.isRequired(method)"
            data-testid="stripe-payment-method"
            @update:model-value="setMethod(method, $event)"
        >
            <template #right>
                <STThumbnail v-bind="getPaymentThumbnail({ method, type: PaymentType.Payment, status: PaymentStatus.Succeeded })" size="large" />
            </template>
        </STCheckboxListItem>
    </STList>
</template>

<script lang="ts" setup>
import { getPaymentThumbnail } from '@stamhoofd/components/payments/paymentIcons';
import { PaymentMethod, PaymentMethodHelper, PaymentStatus, PaymentType } from '@stamhoofd/structures';
import { StripePaymentMethodHelper } from '@stamhoofd/structures/StripePaymentMethod.js';
import STCheckboxListItem from '@stamhoofd/ui/inputs/STCheckboxListItem.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';

const model = defineModel<PaymentMethod[]>({ required: true });

function setMethod(method: PaymentMethod, isOn: boolean) {
    model.value = StripePaymentMethodHelper.methods.filter(m => m === method ? isOn : model.value.includes(m));
}

function getDescription(method: PaymentMethod) {
    switch (method) {
        case PaymentMethod.Bancontact: return $t('Voor klanten met een Belgische bankrekening.');
        case PaymentMethod.CreditCard: return $t('Staat altijd aan bij Stripe.');
        case PaymentMethod.iDEAL: return $t('Voor klanten met een Nederlandse bankrekening. Stripe vraagt je vertegenwoordiger hiervoor een extra identiteitscontrole met een selfie.');
        default: return undefined;
    }
}
</script>
