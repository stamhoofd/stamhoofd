import { RegisteredCompany } from '@stamhoofd/structures/endpoints/RegisteredCompany.js';
import type { Ref } from 'vue';
import { nextTick, ref, shallowRef, watch } from 'vue';

import { useGetRegisteredCompany } from './useGetRegisteredCompany';

/**
 * Keep the data of the company register (KBO) next to a company number that the user can change.
 * It starts looking as soon as the number is complete.
 */
export function useRegisteredCompany(number: Ref<string>, options: {
    /** Called with the result for a complete number, also when it doesn't exist (null) or when the register is unavailable (undefined). */
    onLoaded?: (company: RegisteredCompany | null | undefined) => void;
} = {}) {
    const getRegisteredCompany = useGetRegisteredCompany();

    /** Null when the number doesn't exist, undefined when we don't know (yet). */
    const registeredCompany = shallowRef<RegisteredCompany | null | undefined>();
    const isLoading = ref(false);
    let lookup = Promise.resolve();

    async function load(companyNumber: string, isOutdated: () => boolean) {
        const result = await getRegisteredCompany(companyNumber);
        if (!isOutdated()) {
            registeredCompany.value = result;
            isLoading.value = false;
            options.onLoaded?.(result);
        }
    }

    watch(() => RegisteredCompany.parseNumber(number.value), (companyNumber, _, onCleanup) => {
        let isOutdated = false;
        onCleanup(() => isOutdated = true);

        registeredCompany.value = undefined;
        isLoading.value = !!companyNumber;
        lookup = companyNumber ? load(companyNumber, () => isOutdated) : Promise.resolve();
    }, { immediate: true });

    /** Wait for the lookup of the current number. */
    async function waitUntilLoaded() {
        let previous: Promise<void>;
        do {
            await nextTick();
            previous = lookup;
            await previous;
            // The number can change in the meantime
            await nextTick();
        } while (previous !== lookup);
    }

    return { registeredCompany, isLoading, waitUntilLoaded };
}
