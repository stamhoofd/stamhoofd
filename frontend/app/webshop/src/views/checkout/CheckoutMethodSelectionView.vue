<template>
    <SaveView :loading="loading" :title="title" :action="{ type: 'next' }" @save="goNext">
        <h1>{{ title }}</h1>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STListItem v-for="checkoutMethod in checkoutMethods" :key="checkoutMethod.id" :selectable="!isFull(checkoutMethod)" :disabled="isFull(checkoutMethod)" element-name="label" class="right-stack left-center">
                <template #left>
                    <Radio v-model="selectedMethod" name="choose-checkout-method" :value="checkoutMethod" :disabled="isFull(checkoutMethod)" />
                </template>
                <h2 class="style-title-list">
                    {{ getTypeName(checkoutMethod.type) }}: {{ checkoutMethod.name }}
                </h2>
                <p class="style-description-small">
                    {{ checkoutMethod.description || (checkoutMethod as any).address || "" }}
                </p>
                <p v-if="checkoutMethod.timeSlots.timeSlots.length === 1" class="style-description-small">
                    {{ capitalizeFirstLetter(formatDate(checkoutMethod.timeSlots.timeSlots[0].date)) }} {{ $t('%ZpQ') }} {{ formatMinutes(checkoutMethod.timeSlots.timeSlots[0].startTime) }} - {{ formatMinutes(checkoutMethod.timeSlots.timeSlots[0].endTime) }}
                </p>

                <template v-if="checkoutMethod.timeSlots.timeSlots.length === 1" #right>
                    <span v-if="isFull(checkoutMethod)" class="style-tag error">{{ $t('%Um') }}</span>
                    <span v-else-if="checkoutMethod.timeSlots.timeSlots[0].listedRemainingStock" class="style-tag">{{ timeSlotStockText(checkoutMethod.timeSlots.timeSlots[0]) }}</span>
                </template>
            </STListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
import { timeSlotStockText } from '@stamhoofd/components/helpers/timeSlotStockText.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { SimpleError } from '@stamhoofd/common-errors';
import type { CheckoutMethod } from '@stamhoofd/structures';
import { CheckoutMethodType } from '@stamhoofd/structures';

import { computed, onMounted, ref } from 'vue';
import { useCheckoutManager } from '../../composables/useCheckoutManager';
import { useCheckoutContinue } from '../../composables/useCheckoutContinue';
import { useWebshopManager } from '../../composables/useWebshopManager';
import { isTimeSlotFull } from './isTimeSlotFull';

const props = defineProps<{
    continueCheckout: (navigate: NavigationActions) => Promise<void>;
}>();

const loading = ref(false);
const errors = useErrors();

const navigationActions = useNavigationActions();
const webshopManager = useWebshopManager();
const checkoutManager = useCheckoutManager();
const webshop = computed(() => webshopManager.webshop);
const checkoutMethods = computed(() => webshop.value.meta.checkoutMethods);
const title = computed(() => {
    const types = new Set(checkoutMethods.value.map(method => method.type));
    if (types.size === 1) {
        if (types.has(CheckoutMethodType.Delivery)) {
            return $t('Kies je leveringsmethode');
        }
        if (types.has(CheckoutMethodType.OnSite)) {
            return $t('Kies je locatie');
        }
        return $t('%uD');
    }
    if (types.has(CheckoutMethodType.OnSite)) {
        return $t('Kies hoe je je bestelling wil ontvangen');
    }
    return $t('Kies een afhaal- of leveringsmethode');
});
const availableMethods = computed(() => checkoutMethods.value.filter(method => !isFull(method)));
const selectedMethod = computed({
    get: () => {
        if (checkoutManager.checkout.checkoutMethod) {
            const search = checkoutManager.checkout.checkoutMethod.id;
            const f = availableMethods.value.find(c => c.id === search);
            if (f) {
                return f;
            }
        }
        return availableMethods.value[0] ?? null;
    },
    set: (method: CheckoutMethod | null) => {
        checkoutManager.checkout.checkoutMethod = method;
        checkoutManager.saveCheckout();
    },
},
);

// The time step is skipped for a method with one time slot, so a full slot can only be refused here
function isFull(method: CheckoutMethod) {
    const timeSlots = method.timeSlots.timeSlots;
    return timeSlots.length === 1 && isTimeSlotFull(timeSlots[0], checkoutManager.checkout);
}

function getTypeName(type: CheckoutMethodType) {
    switch (type) {
        case CheckoutMethodType.Takeout: return $t('%xG');
        case CheckoutMethodType.Delivery: return $t('%VX');
        case CheckoutMethodType.OnSite: return $t('%VY');
    }
}

useCheckoutContinue(goNext);

async function goNext() {
    if (loading.value) {
        return;
    }
    // Force checkout save
    selectedMethod.value = selectedMethod.value as any;

    loading.value = true;
    errors.errorBox = null;

    try {
        if (!selectedMethod.value) {
            throw new SimpleError({
                code: 'timeslot_full',
                message: 'All checkout methods are full',
                human: $t('%sf'),
                field: 'timeSlot',
            });
        }
        await props.continueCheckout(navigationActions);
    } catch (e) {
        reportBrowserException('browser.webshop.checkout_method_selection_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    }
    loading.value = false;
}

onMounted(() => {
    const chosen = checkoutMethods.value.find(method => method.id === checkoutManager.checkout.checkoutMethod?.id);
    if (chosen && isFull(chosen)) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'timeslot_full',
            message: 'The chosen checkout method is full',
            human: availableMethods.value.length ? $t('%se') : $t('%sf'),
            field: 'timeSlot',
        }));
    }

    // The progress steps are built from the saved method: save what the radio shows
    selectedMethod.value = selectedMethod.value as any;
});
</script>
