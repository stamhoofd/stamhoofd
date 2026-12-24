import { isXlsxTransformerConcreteColumn } from '@stamhoofd/excel-writer';
import type { Organization } from '@stamhoofd/models';
import { OrganizationFactory, UserFactory } from '@stamhoofd/models';
import type { StamhoofdFilter } from '@stamhoofd/structures';
import {
    ExcelExportType,
    LimitedFilteredRequest,
    PaymentProvider,
    Permissions,
    Platform,
    SortItemDirection,
} from '@stamhoofd/structures';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import {
    getSettlementStatusName,
    SettlementStatus,
} from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { STExpect } from '@stamhoofd/test-utils';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { v4 as uuidv4 } from 'uuid';

import { ExportToExcelEndpoint } from '../endpoints/global/files/ExportToExcelEndpoint.js';
import { ContextInstance } from '../helpers/Context.js';
import { SettlementService } from '../services/SettlementService.js';
import './settlements.js';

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
            const rows: Settlement[] = [];
            let next: LimitedFilteredRequest | undefined = new LimitedFilteredRequest({
                filter,
                limit,
                sort: [{ key: 'settledAt', order: SortItemDirection.DESC }],
            });
            while (next) {
                const page = await loader().fetch(next);
                rows.push(...(page.results as Settlement[]));
                next = page.next;
            }
            return rows;
        });
    };

    const getCells = (row: Settlement) => {
        const cells: Record<string, unknown> = {};
        for (const column of loader().getSheets(Platform.create({}))[0].columns) {
            if (isXlsxTransformerConcreteColumn(column)) {
                cells[column.id] = column.getValue(row).value;
            }
        }
        return cells;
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
        expect(rows.map((row) => row.reference)).toEqual(['NEWEST', 'MIDDLE', 'OLDEST']);
        expect(getCells(rows[0])).toEqual({
            settledAt,
            reference: 'NEWEST',
            provider: 'Mollie',
            amount: 12.34,
            status: getSettlementStatusName(SettlementStatus.Pending),
            // Nothing in the payout explains its amount
            unexplainedAmount: 12.34,
            externalId: newest.externalId,
        });

        // The filter comes from the client, so it may not widen access
        expect(await exportAll(organization, { filter: { organizationId: other.id } })).toEqual([]);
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
        expect(rows.map((row) => row.reference)).toEqual(['STRIPE']);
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
