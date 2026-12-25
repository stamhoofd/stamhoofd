<template>
    <SaveView data-testid="payment-selection-view" :title="needsPay ? $t(`%M7`) : $t(`%X9`)" :loading="loading" :action="action" @save="goNext">
        <template v-if="needsPay">
            <h1>{{ $t('%eU') }}</h1>

            <STErrorsDefault :error-box="errors.errorBox" />

            <PaymentSelectionList v-model="selectedPaymentMethod" :payment-configuration="paymentConfiguration" :amount="checkout.totalPrice" :customer="checkout.customer" :country="organization.address.country" />
        </template>
        <template v-else>
            <h1>{{ $t('%eV') }}</h1>
            <p>{{ $t('%eW') }}</p>

            <STErrorsDefault :error-box="errors.errorBox" />
        </template>

        <PriceBreakdownBox :price-breakdown="checkout.priceBreakown" data-testid="payment-price-breakdown" />
    </SaveView>
</template>

<script lang="ts" setup>
import { ErrorBox } from '#errors/ErrorBox.ts';
import type { NavigationActions } from '#types/NavigationActions.ts';
import PaymentSelectionList from '#views/PaymentSelectionList.vue';
import PriceBreakdownBox from '#views/PriceBreakdownBox.vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import SaveView from '#navigation/SaveView.vue';
import { useErrors } from '#errors/useErrors.ts';
import { useNavigationActions } from '#types/NavigationActions.ts';
import type { RegisterCheckout } from '@stamhoofd/structures';
import { PaymentMethod } from '@stamhoofd/structures';
import type { ViewAction } from '@stamhoofd/ui/actions/viewAction';
import { computed, onMounted, ref } from 'vue';

const props = defineProps<{
    checkout: RegisterCheckout;
    saveHandler: (navigate: NavigationActions) => Promise<void>;
}>();

const errors = useErrors();

const organization = computed(() => props.checkout.singleOrganization!);
const loading = ref(false);
const needsPay = computed(() => props.checkout.totalPrice > 0);
const navigate = useNavigationActions();

const selectedPaymentMethod = computed({
    get: () => props.checkout.paymentMethod,
    set: value => props.checkout.paymentMethod = value,
});

const action = computed<ViewAction>(() => {
    const isOnline = needsPay.value && selectedPaymentMethod.value !== PaymentMethod.Transfer && selectedPaymentMethod.value !== PaymentMethod.PointOfSale;
    return isOnline ? { type: 'finish', text: $t('%eX'), icon: 'card' } : { type: 'finish', text: $t('%X9'), icon: 'success' };
});

onMounted(() => {
    if (!needsPay.value) {
        selectedPaymentMethod.value = null;
        return;
    }
    if (!selectedPaymentMethod.value && paymentMethods.value.length) {
        selectedPaymentMethod.value = paymentMethods.value[0];
    }
});

const paymentMethods = computed(() => organization.value?.meta.registrationPaymentConfiguration.getAvailablePaymentMethods({
    amount: props.checkout.totalPrice,
    customer: props.checkout.customer,
}) ?? []);

const paymentConfiguration = computed(() => organization.value!.meta.registrationPaymentConfiguration);

async function goNext() {
    if (loading.value) {
        return;
    }

    loading.value = true;
    errors.errorBox = null;

    try {
        await props.saveHandler(navigate);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        loading.value = false;
    }
}
</script>
