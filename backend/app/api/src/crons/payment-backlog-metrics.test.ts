import { DataPointType, type MetricData } from '@opentelemetry/sdk-metrics';
import { OrganizationFactory, Payment, Platform } from '@stamhoofd/models';
import { Settlement } from '@stamhoofd/models/models/Settlement.js';
import { Database } from '@stamhoofd/node-database';
import { PaymentMethod, PaymentProvider, PaymentStatus, PaymentType } from '@stamhoofd/structures';
import { SettlementStatus } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { TestUtils } from '@stamhoofd/test-utils';
import { v4 as uuidv4 } from 'uuid';
import { withApplicationMetrics } from '../../tests/helpers/collectApplicationMetrics.js';
import { refreshPaymentBacklogMetrics } from './payment-backlog-metrics.js';

const daySeconds = 24 * 60 * 60;
const now = new Date('2026-06-15T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * daySeconds * 1000);
const paymentPrefix = 'stamhoofd.payment.overdue_pending.';
const settlementPrefix = 'stamhoofd.settlement.unresolved.';

function gauges(metrics: MetricData[], prefix: string) {
    return metrics
        .filter((metric) => metric.descriptor.name.startsWith(prefix))
        .flatMap((metric) => {
            expect(metric.dataPointType).toBe(DataPointType.GAUGE);
            return metric.dataPoints.map(({ attributes, value }) => {
                expect(attributes).toEqual({});
                return [metric.descriptor.name, value];
            });
        })
        .sort();
}

async function createPayment(
    organizationId: string,
    ageInDays: number,
    overrides: Partial<Pick<Payment, 'method' | 'status' | 'type'>> = {},
) {
    const payment = new Payment();
    payment.organizationId = organizationId;
    payment.method = PaymentMethod.Bancontact;
    payment.status = PaymentStatus.Pending;
    payment.price = 10_00;
    payment.createdAt = daysAgo(ageInDays);
    Object.assign(payment, overrides);
    await payment.save();
    return payment;
}

async function createSettlement(
    organizationId: string,
    ageInDays: number,
    overrides: Partial<
        Pick<Settlement, 'provider' | 'status' | 'syncedAt' | 'unexplainedAmount' | 'pendingFees'>
    > = {},
) {
    const settlement = new Settlement();
    settlement.organizationId = organizationId;
    settlement.provider = PaymentProvider.Stripe;
    settlement.externalId = uuidv4();
    settlement.settledAt = daysAgo(ageInDays);
    settlement.syncedAt = now;
    Object.assign(settlement, overrides);
    await settlement.save();
}

describe('Payment backlog metrics', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'], now });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    test('collects cached overdue online payments and retains the snapshot on a failed refresh', async () => {
        const organization = await new OrganizationFactory({}).create();
        const overdue = await createPayment(organization.id, 2);
        const debit = await createPayment(organization.id, 22, {
            method: PaymentMethod.DirectDebit,
            status: PaymentStatus.Created,
        });
        await createPayment(organization.id, 1);
        await createPayment(organization.id, 21, { method: PaymentMethod.DirectDebit });
        await createPayment(organization.id, 30, { method: PaymentMethod.Transfer });
        await createPayment(organization.id, 30, { status: PaymentStatus.Succeeded });
        await createPayment(organization.id, 30, { type: PaymentType.Refund });

        const queries = vi.spyOn(Database.instance, 'select');
        await refreshPaymentBacklogMetrics();
        expect(queries).not.toHaveBeenCalled();

        await withApplicationMetrics(async (collect) => {
            const values = async () => gauges(await collect(), paymentPrefix);
            expect(await values()).toEqual([]);
            expect(queries).not.toHaveBeenCalled();

            await refreshPaymentBacklogMetrics();
            const expected = [
                [paymentPrefix + 'count', 2],
                [paymentPrefix + 'oldest_age.seconds', 22 * daySeconds],
            ];
            expect(await values()).toEqual(expected);

            overdue.status = PaymentStatus.Failed;
            debit.status = PaymentStatus.Succeeded;
            await overdue.save();
            await debit.save();

            queries.mockClear();
            expect(await values()).toEqual(expected);
            expect(queries).not.toHaveBeenCalled();

            queries.mockRejectedValueOnce(new Error('Database unavailable'));
            await expect(refreshPaymentBacklogMetrics()).rejects.toThrow('Database unavailable');
            expect(await values()).toEqual(expected);

            await refreshPaymentBacklogMetrics();
            expect(await values()).toEqual([
                [paymentPrefix + 'count', 0],
                [paymentPrefix + 'oldest_age.seconds', 0],
            ]);
        });
    });

    test('counts each payout across the settlement report categories once', async () => {
        TestUtils.setEnvironment('userMode', 'organization');
        TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'express');
        const membershipOrganization = await new OrganizationFactory({}).create();
        const otherOrganization = await new OrganizationFactory({}).create();
        const platform = await Platform.getForEditing();
        platform.membershipOrganizationId = membershipOrganization.id;
        await platform.save();

        await createSettlement(membershipOrganization.id, 5, {
            unexplainedAmount: 1,
            syncedAt: null,
        });
        await createSettlement(membershipOrganization.id, 8, {
            provider: PaymentProvider.Mollie,
            unexplainedAmount: -1,
            syncedAt: null,
        });
        await createSettlement(membershipOrganization.id, 50, {
            provider: PaymentProvider.Mollie,
            unexplainedAmount: 1,
        });
        await createSettlement(membershipOrganization.id, 50, { syncedAt: null });
        await createSettlement(membershipOrganization.id, 50, {
            status: SettlementStatus.Failed,
            unexplainedAmount: 1,
        });
        await createSettlement(otherOrganization.id, 50, { unexplainedAmount: 1 });
        await createSettlement(otherOrganization.id, 31, { pendingFees: 1 });
        await createSettlement(otherOrganization.id, 32, { pendingFees: 1 });

        await withApplicationMetrics(async (collect) => {
            const values = async () => gauges(await collect(), settlementPrefix);

            await refreshPaymentBacklogMetrics();
            expect(await values()).toEqual([
                [settlementPrefix + 'count', 3],
                [settlementPrefix + 'oldest_age.seconds', 32 * daySeconds],
            ]);

            TestUtils.setEnvironment('STRIPE_CONNECT_METHOD', 'standard');
            await refreshPaymentBacklogMetrics();
            expect(await values()).toEqual([
                [settlementPrefix + 'count', 2],
                [settlementPrefix + 'oldest_age.seconds', 8 * daySeconds],
            ]);
        });
    });
});
