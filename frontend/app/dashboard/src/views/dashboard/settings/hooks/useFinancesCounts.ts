import { Request } from '@stamhoofd/common-networking';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { usePaymentsObjectFetcher } from '@stamhoofd/components/fetchers/usePaymentsObjectFetcher.ts';
import { useReceivableBalancesObjectFetcher } from '@stamhoofd/components/fetchers/useReceivableBalancesObjectFetcher.ts';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { useFeatureFlag } from '@stamhoofd/components/hooks/useFeatureFlag.ts';
import { CountFilteredRequest, mergeFilters } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { onActivated, onDeactivated, onMounted, ref, watch } from 'vue';

import { openTransfersDefaultFilter, transferMethods } from '../../payments/openTransfersFilters';
import { getReceivableBalancesRequiredFilter, receivableBalancesDefaultFilter } from '../../receivable-balances/receivableBalancesFilters';

/**
 * Counts what the transfers and receivable balances tables show when they are opened.
 * A count stays null until it is known, and when it could not be loaded.
 */
export function useFinancesCounts(options: { canViewReceivableBalances: () => boolean }) {
    const paymentsFetcher = usePaymentsObjectFetcher();
    const receivableBalancesFetcher = useReceivableBalancesObjectFetcher();
    useRequestOwner(paymentsFetcher);
    useRequestOwner(receivableBalancesFetcher);
    const getFeatureFlag = useFeatureFlag();

    const openTransfersCount = ref<number | null>(null);
    const receivableBalancesCount = ref<number | null>(null);

    let latestLoad = 0;

    async function loadCount(count: Ref<number | null>, fetchCount: () => Promise<number>) {
        const load = latestLoad;
        let value: number | null = null;

        try {
            value = await fetchCount();
        } catch (error) {
            // The view is gone
            if (Request.isAbortError(error)) {
                return;
            }

            // A failed load clears the count instead of leaving an old number
            reportCaughtException('browser.dashboard.finances_counts')(error);
        }

        // An older answer never replaces a newer one
        if (load === latestLoad) {
            count.value = value;
        }
    }

    function loadCounts() {
        latestLoad++;

        void loadCount(openTransfersCount, () => paymentsFetcher.fetchCount(new CountFilteredRequest({
            filter: mergeFilters([{ method: { $in: transferMethods } }, openTransfersDefaultFilter]),
        })));

        if (options.canViewReceivableBalances()) {
            void loadCount(receivableBalancesCount, () => receivableBalancesFetcher.fetchCount(new CountFilteredRequest({
                filter: mergeFilters([
                    getReceivableBalancesRequiredFilter({ objectType: null, includeOrganizations: getFeatureFlag('organization-receivable-balances') }),
                    receivableBalancesDefaultFilter,
                ]),
            })));
        } else {
            receivableBalancesCount.value = null;
        }
    }

    onMounted(loadCounts);

    // The access rights or packages can change while the view is open
    watch(options.canViewReceivableBalances, loadCounts);

    // The view is kept alive below a table or another tab: payments can change there, so count again when coming back.
    let active = true;

    onDeactivated(() => {
        active = false;
    });

    onActivated(() => {
        if (active) {
            return;
        }
        active = true;
        loadCounts();
    });

    return { openTransfersCount, receivableBalancesCount };
}
