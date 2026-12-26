import type { XlsxTransformerConcreteColumn } from '@stamhoofd/excel-writer';
import { XlsxBuiltInNumberFormat } from '@stamhoofd/excel-writer';
import { Platform } from '@stamhoofd/models';
import { ExcelExportType, getPaymentProviderName } from '@stamhoofd/structures';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import type {
    SettlementLine,
    SettlementLines,
} from '@stamhoofd/structures/settlements/SettlementLine.js';
import {
    getSettlementLines,
    hasKnownContents,
} from '@stamhoofd/structures/settlements/SettlementLine.js';
import { getSettlementStatusName } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { ExportToExcelEndpoint } from '../endpoints/global/files/ExportToExcelEndpoint.js';
import { GetSettlementsEndpoint } from '../endpoints/organization/dashboard/settlements/GetSettlementsEndpoint.js';
import { loadSettlementDetails } from '../helpers/loadSettlementDetails.js';

export type SettlementWithLines = SettlementLines & { settlement: Settlement };
type SettlementWithLine = { settlement: Settlement; line: SettlementLine };

ExportToExcelEndpoint.loaders.set(ExcelExportType.Settlements, {
    fetch: async (requestQuery) => {
        const data = await GetSettlementsEndpoint.buildData(requestQuery);
        const platformName = (await Platform.getSharedStruct()).config.name;

        return {
            results: (await loadSettlementDetails(data.results)).map((settlement) => ({
                settlement,
                ...getSettlementLines(settlement, { platformName }),
            })),
            next: data.next,
        };
    },
    getSheets: () => [
        {
            id: 'settlements',
            name: $t('%Zj6'),
            columns: getSettlementColumns(),
        },
        {
            id: 'revenue',
            name: $t('%aGz'),
            transform: ({ settlement, revenue }: SettlementWithLines): SettlementWithLine[] =>
                revenue.map((line) => ({ settlement, line })),
            columns: getLineColumns(),
        },
        {
            id: 'costs',
            name: $t('%aI0'),
            transform: ({ settlement, costs }: SettlementWithLines): SettlementWithLine[] =>
                costs.map((line) => ({ settlement, line })),
            columns: getLineColumns({ withInvoice: true }),
        },
    ],
});

function getSettlementColumns(): XlsxTransformerConcreteColumn<SettlementWithLines>[] {
    return [
        ...getGeneralColumns(),
        {
            id: 'revenue',
            name: $t('%aGz'),
            width: 16,
            getValue: (row: SettlementWithLines) =>
                getPriceCell(hasKnownContents(row.settlement, row) ? row.revenueTotal : null),
        },
        {
            id: 'costs',
            name: $t('%aI0'),
            width: 16,
            getValue: (row: SettlementWithLines) =>
                getPriceCell(hasKnownContents(row.settlement, row) ? row.costsTotal : null),
        },
        {
            id: 'amount',
            name: $t('%1JL'),
            width: 16,
            getValue: ({ settlement }: SettlementWithLines) => getPriceCell(settlement.amount),
        },
        {
            id: 'status',
            name: $t('%1JM'),
            width: 20,
            getValue: ({ settlement }: SettlementWithLines) => ({
                value: getSettlementStatusName(settlement.status),
            }),
        },
        {
            id: 'unexplainedAmount',
            name: $t('%aIX'),
            width: 16,
            getValue: ({ settlement }: SettlementWithLines) =>
                getPriceCell(settlement.unexplainedAmount),
        },
        getExternalIdColumn(),
    ];
}

function getLineColumns({
    withInvoice = false,
} = {}): XlsxTransformerConcreteColumn<SettlementWithLine>[] {
    return [
        ...getGeneralColumns(),
        {
            id: 'name',
            name: $t('%ZrF'),
            width: 40,
            getValue: ({ line }: SettlementWithLine) => ({
                value: line.name,
            }),
        },
        {
            id: 'description',
            name: $t('%aMW'),
            width: 30,
            getValue: ({ line }: SettlementWithLine) => ({
                value: line.description,
            }),
        },
        ...(withInvoice ? [getInvoiceColumn()] : []),
        {
            id: 'count',
            name: $t('%M4'),
            width: 10,
            getValue: ({ line }: SettlementWithLine) => ({
                value: line.count,
                style: {
                    numberFormat: {
                        id: XlsxBuiltInNumberFormat.Number,
                    },
                },
            }),
        },
        {
            id: 'price',
            name: $t('%1JL'),
            width: 16,
            getValue: ({ line }: SettlementWithLine) => getPriceCell(line.price),
        },
        getExternalIdColumn(),
    ];
}

function getInvoiceColumn(): XlsxTransformerConcreteColumn<SettlementWithLine> {
    return {
        id: 'invoice',
        name: $t('%1Zw'),
        width: 30,
        getValue: ({ line }) => ({
            value: line.invoiceName ?? '',
        }),
    };
}

/**
 * Tells which payout a row is about.
 */
function getGeneralColumns(): XlsxTransformerConcreteColumn<{ settlement: Settlement }>[] {
    return [
        {
            id: 'settledAt',
            name: $t('%7R'),
            width: 16,
            getValue: ({ settlement }) => ({
                value: settlement.settledAt,
                style: {
                    numberFormat: {
                        id: XlsxBuiltInNumberFormat.DateSlash,
                    },
                },
            }),
        },
        {
            id: 'reference',
            name: $t('%J8'),
            width: 40,
            getValue: ({ settlement }) => ({
                value: settlement.reference,
            }),
        },
        {
            id: 'provider',
            name: $t('%wX'),
            width: 20,
            getValue: ({ settlement }) => ({
                value: getPaymentProviderName(settlement.provider),
            }),
        },
    ];
}

function getExternalIdColumn(): XlsxTransformerConcreteColumn<{ settlement: Settlement }> {
    return {
        id: 'externalId',
        name: $t('%aQN'),
        width: 35,
        getValue: ({ settlement }) => ({
            value: settlement.externalId,
        }),
    };
}

function getPriceCell(price: number | null) {
    return {
        value: price === null ? null : price / 1_0000,
        style: {
            numberFormat: {
                id: XlsxBuiltInNumberFormat.Currency2DecimalWithRed,
            },
        },
    };
}
