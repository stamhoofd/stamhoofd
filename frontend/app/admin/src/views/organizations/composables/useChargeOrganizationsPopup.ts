import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import type { CountFilteredRequest } from '@stamhoofd/structures';

export function useChargeOrganizationsPopup() {
    const present = usePresent();

    return {
        present: async (selection: CountFilteredRequest) => {
            await present({
                modalDisplayStyle: 'popup',
                components: [
                    AsyncComponent(() => import('../ChargeOrganizationsView.vue'), {
                        selection,
                    }),
                ],
            });
        },
    };
}
