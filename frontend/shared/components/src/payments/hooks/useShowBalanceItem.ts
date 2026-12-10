import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { LimitedFilteredRequest } from '@stamhoofd/structures';
import { useBalanceItemsFetcher } from '#fetchers/useBalanceItemsObjectFetcher.ts';
import { usePaymentViewLoaders } from '#payments/paymentViewLoaders.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

import PromiseView from '#containers/PromiseView.vue';

export function useShowBalanceItem() {
    const present = usePresent();
    const fetcher = useBalanceItemsFetcher();
    const loaders = usePaymentViewLoaders();

    return async (balanceItemId: string) => {
        const component = new ComponentWithProperties(NavigationController, {
            root: new ComponentWithProperties(PromiseView, {
                promise: async () => {
                    const balanceItems = await fetcher.fetch(new LimitedFilteredRequest({
                        filter: {
                            id: balanceItemId,
                        },
                        limit: 1,
                    }));
                    if (balanceItems.results.length === 0) {
                        Toast.error($t('%ZoF')).show();
                        throw new Error('Balance item not found');
                    }
                    return AsyncComponent(loaders.editBalanceItem, {
                        balanceItem: balanceItems.results[0],
                        isNew: false,
                    });
                },
            }),
        });

        await present({
            components: [component],
            modalDisplayStyle: 'popup',
        });
    };
}
