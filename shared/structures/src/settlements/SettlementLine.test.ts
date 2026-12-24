import { PaymentMethod } from '../PaymentMethod.js';
import { PaymentProvider } from '../PaymentProvider.js';
import { PaymentType } from '../PaymentType.js';
import { ApplicationFeeType } from './ApplicationFeeType.js';
import { SettlementChargeType } from './SettlementChargeType.js';
import {
    SettlementApplicationFeeGroup,
    SettlementApplicationFeeState,
    SettlementChargeGroup,
    SettlementDetails,
    SettlementPaymentGroup,
} from './SettlementDetails.js';
import { SettlementStatus } from './SettlementStatus.js';
import { Formatter } from '@stamhoofd/utility';
import { expect, onTestFinished, test } from 'vitest';
import { getSettlementInvoiceName, getSettlementLines } from './SettlementLine.js';

function createDetails(
    data: Pick<Partial<SettlementDetails>, 'payments' | 'charges' | 'applicationFees'>,
) {
    return SettlementDetails.create({
        provider: PaymentProvider.Mollie,
        reference: '1234567.2612.01',
        amount: 0,
        status: SettlementStatus.Paid,
        settledAt: new Date(2026, 11, 22),
        ...data,
    });
}

const options = { platformName: 'Stamhoofd' };

/**
 * Without translations loaded, $t returns the text without filling in its variables.
 */
function fillInTranslations() {
    const originalT = (globalThis as any).$t;
    onTestFinished(() => {
        (globalThis as any).$t = originalT;
    });
    (globalThis as any).$t = (key: string, replacements?: Record<string, string>) =>
        [key, ...Object.values(replacements ?? {})].join(' ');
}

test('splits a payout in revenue and positive costs, with the largest amounts first', () => {
    const { revenue, costs, revenueTotal, costsTotal } = getSettlementLines(
        createDetails({
            payments: [
                SettlementPaymentGroup.create({
                    method: PaymentMethod.iDEAL,
                    type: PaymentType.Payment,
                    amount: 10_0000,
                    count: 2,
                }),
                SettlementPaymentGroup.create({
                    method: PaymentMethod.Bancontact,
                    type: PaymentType.Payment,
                    amount: 90_0000,
                    count: 3,
                }),
                SettlementPaymentGroup.create({
                    method: PaymentMethod.Bancontact,
                    type: PaymentType.Refund,
                    amount: -45_0000,
                    count: 1,
                }),
            ],
            charges: [
                SettlementChargeGroup.create({
                    type: SettlementChargeType.ProviderAccountFee,
                    amount: -1000,
                    count: 1,
                }),
                SettlementChargeGroup.create({
                    type: SettlementChargeType.ProviderTransactionFee,
                    method: PaymentMethod.Bancontact,
                    amount: -9000,
                    count: 3,
                }),
            ],
            applicationFees: [
                SettlementApplicationFeeGroup.create({
                    type: ApplicationFeeType.Service,
                    state: SettlementApplicationFeeState.Pending,
                    amount: 5_0000,
                    count: 4,
                }),
            ],
        }),
        options,
    );

    expect(revenue.map(({ price, count }) => ({ price, count }))).toEqual([
        { price: 90_0000, count: 3 },
        { price: -45_0000, count: 1 },
        { price: 10_0000, count: 2 },
        { price: 5_0000, count: 4 },
    ]);
    expect(costs.map(({ price, count, isCost }) => ({ price, count, isCost }))).toEqual([
        { price: 9000, count: 3, isCost: true },
        { price: 1000, count: 1, isCost: true },
    ]);
    expect({ revenueTotal, costsTotal }).toEqual({ revenueTotal: 60_0000, costsTotal: 1_0000 });
    expect(new Set([...revenue, ...costs].map((line) => line.id)).size).toBe(6);
});

test('a partner commission is revenue', () => {
    const { revenue, costs } = getSettlementLines(
        createDetails({
            charges: [
                SettlementChargeGroup.create({
                    type: SettlementChargeType.PartnerCommission,
                    amount: 12_4000,
                    count: 1,
                }),
            ],
        }),
        options,
    );

    expect(costs).toEqual([]);
    expect(revenue).toMatchObject([{ price: 12_4000, isCost: false }]);
});

test('tells the costs of the platform apart from those of the provider', () => {
    fillInTranslations();

    const { costs } = getSettlementLines(
        createDetails({
            charges: [
                SettlementChargeGroup.create({
                    type: SettlementChargeType.ApplicationFeeService,
                    amount: -2000,
                    count: 1,
                }),
                SettlementChargeGroup.create({
                    type: SettlementChargeType.ProviderAccountFee,
                    amount: -1000,
                    count: 1,
                }),
            ],
        }),
        options,
    );

    expect(costs.map((line) => line.description)).toEqual([
        expect.stringContaining('Stamhoofd'),
        expect.stringContaining('Mollie'),
    ]);
});

test('money that came back is revenue, and money that was held back a cost', () => {
    const { revenue, costs } = getSettlementLines(
        createDetails({
            charges: [
                SettlementChargeGroup.create({
                    type: SettlementChargeType.BalanceMovement,
                    amount: 50_0000,
                    count: 1,
                }),
                SettlementChargeGroup.create({
                    type: SettlementChargeType.Reserve,
                    amount: -5_0000,
                    count: 1,
                }),
            ],
        }),
        options,
    );

    expect(revenue).toMatchObject([{ price: 50_0000, isCost: false }]);
    expect(costs).toMatchObject([{ price: 5_0000, isCost: true }]);
});

test('costs on a different invoice are separate lines', () => {
    const { costs } = getSettlementLines(
        createDetails({
            charges: [
                SettlementChargeGroup.create({
                    type: SettlementChargeType.ProviderTransactionFee,
                    method: PaymentMethod.Bancontact,
                    providerInvoiceId: 'MOLR2026.0010',
                    amount: -2000,
                    count: 2,
                }),
                SettlementChargeGroup.create({
                    type: SettlementChargeType.ProviderTransactionFee,
                    method: PaymentMethod.Bancontact,
                    amount: -1000,
                    count: 1,
                }),
            ],
        }),
        options,
    );

    expect(costs).toMatchObject([
        { invoiceName: 'MOLR2026.0010', filter: { providerInvoiceId: 'MOLR2026.0010' } },
        { invoiceName: null, filter: { providerInvoiceId: null } },
    ]);
    expect(costs[0].id).not.toBe(costs[1].id);
});

test('an invoice of Stripe is named after its month, because its number is unknown', () => {
    expect(getSettlementInvoiceName('stripe-2026-01')).toBe(
        'Stripe · ' + Formatter.month(1) + ' 2026',
    );
    expect(getSettlementInvoiceName('2026001')).toBe('2026001');
});

test('lines that only differ in their invoice keep the same order', () => {
    const charges = ['MOLR2026.0011', 'MOLR2026.0010'].map((providerInvoiceId) =>
        SettlementChargeGroup.create({
            type: SettlementChargeType.ProviderTransactionFee,
            method: PaymentMethod.Bancontact,
            providerInvoiceId,
            amount: -1000,
            count: 1,
        }),
    );

    for (const order of [charges, [...charges].reverse()]) {
        const { costs } = getSettlementLines(createDetails({ charges: order }), options);
        expect(costs.map((line) => line.invoiceName)).toEqual(['MOLR2026.0010', 'MOLR2026.0011']);
    }
});
