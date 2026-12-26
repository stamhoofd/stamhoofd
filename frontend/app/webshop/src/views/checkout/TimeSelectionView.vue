<template>
    <SaveView :title="title" :loading="loading" :action="{ type: 'next' }" @save="goNext">
        <h1>
            {{ title }}
        </h1>

        <p v-if="checkoutMethod.type === 'Takeout'">
            {{ $t('%Xy') }} {{ checkoutMethod.name ? checkoutMethod.name + ',' : '' }} {{ (checkoutMethod as any).address }}
        </p>

        <p v-if="checkoutMethod.type === 'OnSite'">
            {{ $t('%Xz') }} {{ checkoutMethod.name ? checkoutMethod.name + ',' : '' }} {{ (checkoutMethod as any).address }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STListItem v-for="(slot, index) in timeSlots" :key="index" :selectable="!isFull(slot)" :disabled="isFull(slot)" element-name="label" class="right-stack left-center">
                <template #left>
                    <Radio v-model="selectedSlot" name="choose-time-slot" :value="slot" :disabled="isFull(slot)" />
                </template>
                <h2 class="style-title-list">
                    {{ formatDateWithDay(slot.date) }}
                </h2>
                <p class="style-description">
                    {{ $t('%Ur') }} {{ formatMinutes(slot.startTime) }} - {{ formatMinutes(slot.endTime) }}
                </p>

                <template #right>
                    <span v-if="isFull(slot)" class="style-tag error">{{ $t('%Um') }}</span>
                    <span v-else-if="slot.listedRemainingStock" class="style-tag">{{ timeSlotStockText(slot) }}</span>
                </template>
            </STListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
import { timeSlotStockText } from '@stamhoofd/components/helpers/timeSlotStockText.ts';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox.ts';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import type { NavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions.ts';
import { CheckoutMethodType, WebshopTimeSlot } from '@stamhoofd/structures';
import { SimpleError } from '@stamhoofd/common-errors';
import { computed, onMounted, ref } from 'vue';

import { useCheckoutManager } from '../../composables/useCheckoutManager';
import { useCheckoutContinue } from '../../composables/useCheckoutContinue';
import { isTimeSlotFull } from './isTimeSlotFull';

const props = defineProps<{
    continueCheckout: (navigate: NavigationActions) => Promise<void>;
}>();

const loading = ref(false);
const errors = useErrors();
const checkoutManager = useCheckoutManager();
const navigationActions = useNavigationActions();

const title = computed(() => {
    if (checkoutMethod.value.type === CheckoutMethodType.Takeout) {
        return $t('%a7l');
    }
    if (checkoutMethod.value.type === CheckoutMethodType.Delivery) {
        return $t('%a4r');
    }
    if (checkoutMethod.value.type === CheckoutMethodType.OnSite) {
        return $t('%a1x');
    }
    return $t('%a6h');
});

const checkoutMethod = computed(() => checkoutManager.checkout.checkoutMethod!);
const timeSlots = computed(() => checkoutManager.checkout.checkoutMethod!.timeSlots.timeSlots.slice().sort(WebshopTimeSlot.sort));
const availableSlots = computed(() => timeSlots.value.filter(slot => !isFull(slot)));
const selectedSlot = computed({
    get: () => {
        const chosen = checkoutManager.checkout.timeSlot;
        if (chosen) {
            return availableSlots.value.find(t => t.id === chosen.id) ?? availableSlots.value[0] ?? null;
        }
        return availableSlots.value[0] ?? null;
    },
    set: (timeSlot: WebshopTimeSlot | null) => {
        checkoutManager.checkout.timeSlot = timeSlot;
        checkoutManager.saveCheckout();
    },
});

function isFull(slot: WebshopTimeSlot) {
    return isTimeSlotFull(slot, checkoutManager.checkout);
}

useCheckoutContinue(goNext);

async function goNext() {
    if (loading.value) {
        return;
    }
    // Force checkout save
    selectedSlot.value = selectedSlot.value as any;
    loading.value = true;
    errors.errorBox = null;

    try {
        if (!selectedSlot.value) {
            throw new SimpleError({
                code: 'timeslot_full',
                message: 'All timeslots are full',
                human: $t('Alle tijdstippen zijn helaas volzet.'),
                field: 'timeSlot',
            });
        }
        await props.continueCheckout(navigationActions);
    } catch (e) {
        reportBrowserException('browser.webshop.time_selection_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    }
    loading.value = false;
}

onMounted(() => {
    const chosen = timeSlots.value.find(slot => slot.id === checkoutManager.checkout.timeSlot?.id);
    if (chosen && isFull(chosen)) {
        errors.errorBox = new ErrorBox(new SimpleError({
            code: 'timeslot_full',
            message: 'The chosen timeslot is full',
            human: availableSlots.value.length ? $t('%se') : $t('Alle tijdstippen zijn helaas volzet.'),
            field: 'timeSlot',
        }));
    }

    // Force minimum selection
    selectedSlot.value = selectedSlot.value as any;
});
</script>
