import { OrganizationFactory, Platform } from '@stamhoofd/models';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import { PaymentProvider } from '@stamhoofd/structures';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { createSettlement } from '../../../tests/helpers/createSettlement.js';
import { getProblemSettlementFilters } from './settlementCriteria.js';

test('skips reconciliation without a membership organization even when invoicing is enabled', async () => {
    TestUtils.setEnvironment('userMode', 'organization');
    TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'express');
    const platform = await Platform.getForEditing();
    platform.membershipOrganizationId = null;
    await platform.save();

    expect(await getProblemSettlementFilters(new Date())).toBeNull();
});

test('selects platform discrepancies and overdue fees in their own report categories', async () => {
    const now = new Date('2026-06-15T12:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], now });
    try {
        TestUtils.setEnvironment('userMode', 'organization');
        TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'express');
        const { id } = await new OrganizationFactory({}).create();
        const other = await new OrganizationFactory({}).create();
        const platform = await Platform.getForEditing();
        platform.membershipOrganizationId = id;
        await platform.save();

        const stripe = await createSettlement(id, 5, { unexplainedAmount: 1 });
        const mollie = await createSettlement(id, 8, {
            provider: PaymentProvider.Mollie,
            unexplainedAmount: -1,
            syncedAt: null,
        });
        await createSettlement(id, 50, { provider: PaymentProvider.Mollie, unexplainedAmount: 1 });
        await createSettlement(id, 50, { syncedAt: null });
        await createSettlement(id, 50, { status: SettlementStatus.Failed, unexplainedAmount: 1 });
        await createSettlement(other.id, 50, { unexplainedAmount: 1 });
        await createSettlement(other.id, 31, { pendingFees: 1 });
        const fees = await createSettlement(other.id, 32, { pendingFees: 1 });

        const filters = await getProblemSettlementFilters(now);
        if (!filters?.stalePendingFees) throw new Error('Expected fee invoicing to be enabled');
        for (const [filter, payout] of [
            [filters.unexplained, stripe],
            [filters.unsynced, mollie],
            [filters.stalePendingFees, fees],
        ] as const) {
            const matches = await Settlement.select().where(filter).fetch();
            expect(matches.map((s) => s.id)).toEqual([payout.id]);
        }

        TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'standard');
        expect((await getProblemSettlementFilters(now))?.stalePendingFees).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});
