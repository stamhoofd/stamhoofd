import { isXlsxTransformerConcreteColumn } from '@stamhoofd/excel-writer';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, Payment, UserFactory } from '@stamhoofd/models';
import { ApplicationFee } from '@stamhoofd/models/models/ApplicationFee.js';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import {
    ExcelExportType,
    LimitedFilteredRequest,
    PaymentMethod,
    PaymentProvider,
    PaymentStatus,
    Permissions,
    Platform,
    SortItemDirection,
} from '@stamhoofd/structures';
import { ApplicationFeeType } from '@stamhoofd/structures/settlements/ApplicationFeeType.js';
import { SettlementChargeType } from '@stamhoofd/structures/settlements/SettlementChargeType.js';
import {
    getSettlementStatusName,
    SettlementStatus,
} from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import './settlements.js';
import { ExportToExcelEndpoint } from '../endpoints/global/files/ExportToExcelEndpoint.js';
import { ContextInstance } from '../helpers/Context.js';
import { SettlementService } from '../services/SettlementService.js';
import type { SettlementWithLines } from './settlements.js';

describe('ExcelLoader.Settlements', () => {
    const loader = () => ExportToExcelEndpoint.loaders.get(ExcelExportType.Settlements)!;

    const createOrganization = async ({ featureFlag = true } = {}) => {
        const organization = await new OrganizationFactory({}).create();
        organization.privateMeta.featureFlags = featureFlag ? ['settlements'] : [];
        await organization.save();
        return organization;
    };

    const createSettlement = async (
        organization: Organization,
        reference: string,
        settledAt: Date,
        { provider = PaymentProvider.Mollie, status = SettlementStatus.Paid } = {},
    ) => {
        return await SettlementService.upsertSettlement({
            provider,
            externalId: 'stl_' + uuidv4(),
            organizationId: organization.id,
            reference,
            amount: 12_3400,
            settledAt,
            status,
        });
    };

    /**
     * Reads every page, the way an export does.
     */
    const exportAll = async (
        organization: Organization,
        {
            filter = null,
            level = PermissionLevel.Full,
            limit = 100,
        }: { filter?: StamhoofdFilter; level?: PermissionLevel; limit?: number } = {},
    ) => {
        const user = await new UserFactory({
            organization,
            permissions: level === PermissionLevel.None ? null : Permissions.create({ level }),
        }).create();

        return await ContextInstance.startForUser(user, organization, async () => {
            const rows: SettlementWithLines[] = [];
            let next: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
                filter,
                limit,
                sort: [{ key: 'settledAt', order: SortItemDirection.DESC }],
            });
            while (next) {
                const page = await loader().fetch(next);
                rows.push(...(page.results as SettlementWithLines[]));
                next = page.next;
            }
            return rows;
        });
    };

    /**
     * The rows of one sheet, with the value of every column.
     */
    const getSheetRows = (sheetId: string, results: SettlementWithLines[]) => {
        const sheet = loader()
            .getSheets(Platform.create({}))
            .find((s) => s.id === sheetId)!;
        const rows = sheet.transform ? results.flatMap((r) => sheet.transform!(r)) : results;

        return rows.map((row) => {
            const cells: Record<string, unknown> = {};
            for (const column of sheet.columns) {
                if (isXlsxTransformerConcreteColumn(column)) {
                    cells[column.id] = column.getValue(row).value;
                }
            }
            return cells;
        });
    };

    const addPayment = async (
        settlement: Awaited<ReturnType<typeof createSettlement>>,
        method: PaymentMethod,
        price: number,
        cost: number,
        providerInvoiceId: string | null = null,
    ) => {
        const payment = new Payment();
        payment.organizationId = settlement.organizationId;
        payment.method = method;
        payment.provider = settlement.provider;
        payment.status = PaymentStatus.Succeeded;
        payment.price = price;
        payment.paidAt = settlement.settledAt;
        await payment.save();

        await SettlementService.upsertPaymentLine(settlement, {
            paymentId: payment.id,
            amount: price,
            externalId: 'txn_' + uuidv4(),
            occurredAt: settlement.settledAt,
        });
        await SettlementService.upsertCharge({
            type: SettlementChargeType.ProviderTransactionFee,
            externalId: 'txn_' + uuidv4(),
            amount: -cost,
            providerInvoiceId,
            organizationId: settlement.organizationId,
            settlementId: settlement.id,
            paymentId: payment.id,
            occurredAt: settlement.settledAt,
        });
    };

    const addApplicationFee = async (
        settlement: Awaited<ReturnType<typeof createSettlement>>,
        amount: number,
    ) => {
        const fee = new ApplicationFee();
        fee.externalId = 'fee_' + uuidv4();
        fee.type = ApplicationFeeType.Service;
        fee.amount = amount;
        fee.organizationId = settlement.organizationId;
        fee.settlementId = settlement.id;
        fee.occurredAt = settlement.settledAt;
        await fee.save();
    };

    test('exports the payouts of the organization, over multiple pages', async () => {
        const organization = await createOrganization();
        const settledAt = new Date(Date.UTC(2026, 10, 10, 12));
        const newest = await createSettlement(organization, 'NEWEST', settledAt, {
            status: SettlementStatus.Pending,
        });
        await SettlementService.refreshTotals(newest);
        await createSettlement(organization, 'MIDDLE', new Date(Date.UTC(2026, 10, 9, 12)));
        await createSettlement(organization, 'OLDEST', new Date(Date.UTC(2026, 10, 8, 12)));

        const other = await createOrganization();
        await createSettlement(other, 'OTHER', settledAt);

        const rows = await exportAll(organization, { limit: 1 });
        expect(rows.map((row) => row.settlement.reference)).toEqual(['NEWEST', 'MIDDLE', 'OLDEST']);
        expect(getSheetRows('settlements', rows)[0]).toEqual({
            settledAt,
            reference: 'NEWEST',
            provider: 'Mollie',
            // The provider did not report yet what is in the payout
            revenue: null,
            costs: null,
            amount: 12.34,
            status: getSettlementStatusName(SettlementStatus.Pending),
            // Nothing in the payout explains its amount
            unexplainedAmount: 12.34,
            externalId: newest.externalId,
        });

        // The filter comes from the client, so it may not widen access
        expect(await exportAll(organization, { filter: { organizationId: other.id } })).toEqual([]);
    });

    test('exports the revenue and costs of every payout, and their totals', async () => {
        const organization = await createOrganization();
        const first = await createSettlement(
            organization,
            'FIRST',
            new Date(Date.UTC(2026, 10, 10, 12)),
        );
        await addPayment(first, PaymentMethod.Bancontact, 10_0000, 3900);
        await addPayment(first, PaymentMethod.Bancontact, 20_0000, 3900);
        await addPayment(first, PaymentMethod.CreditCard, 5_0000, 5000);

        const second = await createSettlement(
            organization,
            'SECOND',
            new Date(Date.UTC(2026, 10, 9, 12)),
        );
        await addPayment(second, PaymentMethod.Bancontact, 7_0000, 3900);
        await addApplicationFee(first, 2_0000);
        await addApplicationFee(second, 1_0000);

        const results = await exportAll(organization);

        expect(getSheetRows('settlements', results)).toMatchObject([
            { reference: 'FIRST', revenue: 37, costs: 1.28 },
            { reference: 'SECOND', revenue: 8, costs: 0.39 },
        ]);

        // The largest amounts of a payout first
        const revenue = getSheetRows('revenue', results);
        expect(revenue).toMatchObject([
            { reference: 'FIRST', settledAt: first.settledAt, count: 2, price: 30 },
            { reference: 'FIRST', count: 1, price: 5 },
            { reference: 'FIRST', count: 1, price: 2 },
            { reference: 'SECOND', externalId: second.externalId, count: 1, price: 7 },
            { reference: 'SECOND', count: 1, price: 1 },
        ]);
        expect(revenue[0].name).toBe(revenue[3].name);
        expect(revenue[0].name).not.toBe(revenue[1].name);

        // Revenue is not billed by an invoice
        expect(revenue[0]).not.toHaveProperty('invoice');

        // Costs are positive amounts
        expect(getSheetRows('costs', results)).toMatchObject([
            { reference: 'FIRST', count: 2, price: 0.78 },
            { reference: 'FIRST', count: 1, price: 0.5 },
            { reference: 'SECOND', count: 1, price: 0.39 },
        ]);
    });

    test('exports the costs per invoice', async () => {
        const organization = await createOrganization();
        const settlement = await createSettlement(
            organization,
            'PAYOUT',
            new Date(Date.UTC(2026, 10, 3, 12)),
        );
        await addPayment(settlement, PaymentMethod.Bancontact, 10_0000, 3900, 'MOLR2026.0010');
        await addPayment(settlement, PaymentMethod.Bancontact, 10_0000, 3900, 'MOLR2026.0010');
        await addPayment(settlement, PaymentMethod.Bancontact, 10_0000, 3900);

        const results = await exportAll(organization);
        expect(getSheetRows('costs', results)).toMatchObject([
            { invoice: 'MOLR2026.0010', count: 2, price: 0.78 },
            { invoice: '', count: 1, price: 0.39 },
        ]);
        expect(getSheetRows('revenue', results)).toHaveLength(1);
    });

    test('the totals are zero, not unknown, when a synced payout has no contents', async () => {
        const organization = await createOrganization();
        const settlement = await createSettlement(
            organization,
            'EMPTY',
            new Date(Date.UTC(2026, 10, 10, 12)),
        );
        expect(getSheetRows('settlements', await exportAll(organization))).toMatchObject([
            { revenue: null, costs: null },
        ]);

        await SettlementService.finishSync(settlement, { transactionCount: 0, errors: [] });
        expect(getSheetRows('settlements', await exportAll(organization))).toMatchObject([
            { revenue: 0, costs: 0, unexplainedAmount: 12.34 },
        ]);
    });

    test('keeps the contents with their own payout when there are more than fit in one query', async () => {
        const organization = await createOrganization();
        for (let day = 1; day <= 12; day++) {
            const settlement = await createSettlement(
                organization,
                'PAYOUT-' + day,
                new Date(Date.UTC(2026, 10, day, 12)),
            );
            await addPayment(settlement, PaymentMethod.Bancontact, day * 1_0000, 1000);
            if (day === 6) {
                // Large enough to get its own query
                settlement.transactionCount = 50_000;
                await settlement.save();
            }
        }

        const results = await exportAll(organization);
        expect(
            getSheetRows('settlements', results).map(({ reference, revenue }) => [
                reference,
                revenue,
            ]),
        ).toEqual(Array.from({ length: 12 }, (_, index) => ['PAYOUT-' + (12 - index), 12 - index]));
    });

    test('only exports the payouts in the filter', async () => {
        const organization = await createOrganization();
        const settledAt = new Date(Date.UTC(2026, 10, 10, 12));
        await createSettlement(organization, 'MOLLIE', settledAt);
        await createSettlement(organization, 'STRIPE', settledAt, {
            provider: PaymentProvider.Stripe,
        });

        const rows = await exportAll(organization, {
            filter: { provider: PaymentProvider.Stripe },
        });
        expect(rows.map((row) => row.settlement.reference)).toEqual(['STRIPE']);
    });

    test('is refused without finance permissions or without the feature flag', async () => {
        const organization = await createOrganization();
        await expect(exportAll(organization, { level: PermissionLevel.Read })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );
        await expect(exportAll(organization, { level: PermissionLevel.None })).rejects.toThrow(
            STExpect.simpleError({ code: 'permission_denied' }),
        );

        const withoutFlag = await createOrganization({ featureFlag: false });
        await expect(exportAll(withoutFlag)).rejects.toThrow(
            STExpect.simpleError({ code: 'not_available' }),
        );
    });
});
