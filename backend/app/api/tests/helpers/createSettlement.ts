import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import { PaymentProvider } from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

/** Create a paid, reconciled Stripe payout unless a test overrides those defaults. */
export async function createSettlement(
    organizationId: string,
    ageInDays: number,
    overrides: Partial<
        Pick<Settlement, 'provider' | 'status' | 'syncedAt' | 'unexplainedAmount' | 'pendingFees'>
    > = {},
): Promise<Settlement> {
    const settlement = new Settlement();
    settlement.organizationId = organizationId;
    settlement.provider = PaymentProvider.Stripe;
    settlement.externalId = uuidv4();
    settlement.settledAt = new Date(Date.now() - ageInDays * 86_400_000);
    settlement.syncedAt = new Date();
    Object.assign(settlement, overrides);
    await settlement.save();
    return settlement;
}
