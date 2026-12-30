import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';

/** When something takes longer, the rest does not wait for it. */
const maximumWait = 5000;

/**
 * The orders, tickets and comparison arrive one after the other. They appear together, so the chart and lists do not
 * change several times while the page opens.
 */
export function useStatisticsReveal(orders: Readonly<Ref<PrivateOrderWithTickets[] | null>>, isComplete: Readonly<Ref<boolean>>, animated: Ref<boolean>) {
    const stoppedWaiting = ref(false);
    let timer: ReturnType<typeof setTimeout> | null = null;

    watch(orders, () => {
        timer ??= setTimeout(() => stoppedWaiting.value = true, maximumWait);
    });

    watch(isComplete, async (isComplete) => {
        if (isComplete) {
            stoppedWaiting.value = true;
            await nextTick();
            animated.value = true;
        }
    });

    onBeforeUnmount(() => {
        if (timer) {
            clearTimeout(timer);
        }
    });

    return computed(() => !!orders.value && stoppedWaiting.value);
}
