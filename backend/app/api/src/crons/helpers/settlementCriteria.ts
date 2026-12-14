import { Platform } from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import type { SQLWhere } from '@stamhoofd/node-sql';
import { PaymentProvider } from '@stamhoofd/structures';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';

/** Allow the monthly invoicer a full billing cycle before flagging pending fees. */
const MAXIMUM_PENDING_FEES_AGE_MS = 31 * 24 * 60 * 60 * 1000;

/**
 * The sync stores fees even when automatic invoicing is off. In that case
 * uninvoiced fees are expected and should not be reported as overdue.
 */
export function isApplicationFeeInvoicingEnabled(): boolean {
    return STAMHOOFD.userMode === 'organization' && STAMHOOFD.STRIPE_CONNECT_METHOD === 'express';
}

type ProblemSettlementFilters = {
    unexplained: SQLWhere;
    unsynced: SQLWhere;
    stalePendingFees: SQLWhere | null;
};

/**
 * Select paid payouts for the nightly reconciliation report. Both platform
 * checks require a nonzero unexplained amount: Stripe payouts qualify immediately,
 * other providers only while unsynced. With invoicing enabled, overdue pending fees
 * qualify independently of the payout's organization or provider.
 *
 * @returns No filters if the platform has no membership organization.
 */
export async function getProblemSettlementFilters(
    now: Date,
): Promise<ProblemSettlementFilters | null> {
    const { membershipOrganizationId } = await Platform.getShared();
    if (!membershipOrganizationId) return null;

    const paid = SQL.where('status', SettlementStatus.Paid);
    const platformDelta = paid
        .and('organizationId', membershipOrganizationId)
        .and('unexplainedAmount', '!=', 0);

    return {
        unexplained: platformDelta.and('provider', PaymentProvider.Stripe), // Mollie deltas are unreliable.
        unsynced: platformDelta.and('syncedAt', null),
        stalePendingFees: isApplicationFeeInvoicingEnabled()
            ? paid
                  .and('pendingFees', '!=', 0)
                  .and('settledAt', '<', new Date(now.getTime() - MAXIMUM_PENDING_FEES_AGE_MS))
            : null,
    };
}
