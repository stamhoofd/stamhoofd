import type { StamhoofdFilter } from '@stamhoofd/structures';
import { PaymentMethod, PaymentStatus } from '@stamhoofd/structures';

/** The transfers table only shows bank transfers. */
export const transferMethods = [PaymentMethod.Transfer];

/** What the transfers table shows when it is opened: transfers that are not marked as paid yet. */
export const openTransfersDefaultFilter: StamhoofdFilter = {
    status: {
        $in: [
            PaymentStatus.Pending,
            PaymentStatus.Created,
        ],
    },
};
