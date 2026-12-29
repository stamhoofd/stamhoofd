import { useShow } from '@stamhoofd/browser-navigation';
import type { BalanceItemType } from '@stamhoofd/structures';
import { isFeeBalanceItemType } from '@stamhoofd/structures/billing/BalanceItemFees.js';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { reportCaughtException } from '#errors/reportCaughtException';
import { useContext } from '#hooks/useContext.ts';

/**
 * Opens the payments behind a balance item with service or transaction fees. Only the organization that
 * pays the fees can see them, because they are payments of its own customers.
 */
export function useShowBalanceItemFees() {
    const context = useContext();
    const show = useShow();

    function canShowFees({ type, payingOrganizationId }: { type: BalanceItemType; payingOrganizationId: string | null }) {
        return isFeeBalanceItemType(type)
            && payingOrganizationId !== null
            && context.value.organization?.id === payingOrganizationId
            && context.value.auth.hasAccessRight(AccessRight.OrganizationFinanceDirector);
    }

    /**
     * @param coveredAmount How much of the balance item the opened invoice or payment covers, including VAT
     */
    function showFees({ balanceItemId, title, coveredAmount = null, openedFrom = null }: { balanceItemId: string; title: string; coveredAmount?: number | null; openedFrom?: 'invoice' | 'payment' | null }) {
        show({
            components: [
                AsyncComponent(() => import('#payments/BalanceItemFeesView.vue'), { balanceItemId, title, coveredAmount, openedFrom }),
            ],
        }).catch(reportCaughtException('browser.navigation.show'));
    }

    return { canShowFees, showFees };
}
