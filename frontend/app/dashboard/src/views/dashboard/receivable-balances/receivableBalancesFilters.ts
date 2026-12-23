import type { StamhoofdFilter } from '@stamhoofd/structures';
import { ReceivableBalanceType } from '@stamhoofd/structures';

/** What the receivable balances table shows when it is opened: everyone who still has to pay something. */
export const receivableBalancesDefaultFilter: StamhoofdFilter = {
    $or: [
        { $not: { amountOpen: { $eq: 0 } } },
        { $not: { amountPending: { $eq: 0 } } },
        { $not: { nextDueAt: { $eq: null } } },
    ],
};

export function getReceivableBalancesRequiredFilter(options: { objectType: ReceivableBalanceType | null; includeOrganizations: boolean }): StamhoofdFilter {
    if (options.objectType) {
        return {
            objectType: options.objectType,
        };
    }

    return {
        objectType: {
            $in: options.includeOrganizations ? [ReceivableBalanceType.member, ReceivableBalanceType.userWithoutMembers, ReceivableBalanceType.organization] : [ReceivableBalanceType.member, ReceivableBalanceType.userWithoutMembers],
        },
    };
}
