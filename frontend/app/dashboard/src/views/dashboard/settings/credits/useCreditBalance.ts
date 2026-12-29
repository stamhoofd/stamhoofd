import type { Decoder } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import { CreditBalance } from '@stamhoofd/structures/billing/CreditBalance.js';
import type { Ref } from 'vue';
import { ref } from 'vue';

/** The credits the current organization can use at the selling organization */
export function useCreditBalance(sellingOrganizationId: string) {
    const context = useContext();
    const owner = useRequestOwner();
    const credits = ref(null) as Ref<CreditBalance | null>;

    async function loadCredits() {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/billing/${sellingOrganizationId}/credits`,
            decoder: CreditBalance as Decoder<CreditBalance>,
            shouldRetry: true,
            owner,
        });
        credits.value = response.data;
    }

    return { credits, loadCredits };
}
