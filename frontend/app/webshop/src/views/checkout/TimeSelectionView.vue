<template>
    <SaveView :title="title" :loading="loading" save-icon-right="arrow-right" :save-text="$t('%16p')" :prefer-large-button="true" @save="goNext">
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
            <STListItem v-for="(slot, index) in timeSlots" :key="index" :selectable="true" element-name="label" class="right-stack left-center">
                <template #left>
                    <Radio v-model="selectedSlot" name="choose-time-slot" :value="slot" />
                </template>
                <h2 class="style-title-list">
                    {{ formatDateWithDay(slot.date) }}
                </h2>
                <p class="style-description">
                    {{ $t('%Ur') }} {{ formatMinutes(slot.startTime) }} - {{ formatMinutes(slot.endTime) }}
                </p>

                <template #right>
                    <span v-if="slot.listedRemainingStock === 0" class="style-tag error">{{ $t('%Um') }}</span>
                    <span v-else-if="slot.listedRemainingStock !== null" class="style-tag">{{ $t('%Un') }} {{ slot.listedRemainingStock }} {{ slot.remainingPersons !== null ? (slot.listedRemainingStock === 1 ? "persoon" : "personen") : (slot.listedRemainingStock === 1 ? "plaats" : "plaatsen") }}</span>
                </template>
            </STListItem>
        </STList>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportBrowserException } from '@stamhoofd/components/errors/reportCaughtException';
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
import { computed, onMounted, ref } from 'vue';

import { useCheckoutManager } from '../../composables/useCheckoutManager';
import { useCheckoutContinue } from '../../composables/useCheckoutContinue';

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
const selectedSlot = computed({
    get: () => {
        if (checkoutManager.checkout.timeSlot) {
            return timeSlots.value.find(t => t.id === checkoutManager.checkout.timeSlot!.id) ?? timeSlots.value[0];
        }
        return timeSlots.value[0];
    },
    set: (timeSlot: WebshopTimeSlot) => {
        checkoutManager.checkout.timeSlot = timeSlot;
        checkoutManager.saveCheckout();
    },
});

useCheckoutContinue(goNext);

async function goNext() {
    if (loading.value || !selectedSlot.value) {
        return;
    }
    // Force checkout save
    selectedSlot.value = selectedSlot.value as any;
    loading.value = true;
    errors.errorBox = null;

    try {
        await props.continueCheckout(navigationActions);
    } catch (e) {
        reportBrowserException('browser.webshop.time_selection_view', e);
        console.error(e);
        errors.errorBox = new ErrorBox(e);
    }
    loading.value = false;
}

onMounted(() => {
    // Force minimum selection
    selectedSlot.value = selectedSlot.value as any;
});
</script>
