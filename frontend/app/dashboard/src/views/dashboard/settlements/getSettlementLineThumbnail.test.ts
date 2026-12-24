import { PaymentMethod, PaymentProvider } from '@stamhoofd/structures';
import { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import { SettlementChargeGroup, SettlementDetails } from '@stamhoofd/structures/settlements/SettlementDetails.js';
import { getSettlementLines } from '@stamhoofd/structures/settlements/SettlementLine.js';
import { expect, test } from 'vitest';
import { getSettlementLineThumbnail } from './getSettlementLineThumbnail';

function getThumbnail(charge: SettlementChargeGroup) {
    const details = SettlementDetails.create({
        provider: PaymentProvider.Mollie,
        settledAt: new Date(2026, 11, 22),
        charges: [charge],
    });
    const { revenue, costs } = getSettlementLines(details, { platformName: 'Stamhoofd' });
    return getSettlementLineThumbnail([...revenue, ...costs][0], details.provider);
}

test('a partner commission has the logo of the provider, a transaction cost that of its payment method', () => {
    expect(getThumbnail(SettlementChargeGroup.create({ type: SettlementChargeType.PartnerCommission, amount: 12_4000, count: 1 })).src).toContain('mollie');
    expect(getThumbnail(SettlementChargeGroup.create({ type: SettlementChargeType.ProviderTransactionFee, method: PaymentMethod.Bancontact, amount: -3900, count: 1 })).src).not.toContain('mollie');
});
