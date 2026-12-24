import type { XlsxTransformerConcreteColumn } from '@stamhoofd/excel-writer';
import { XlsxBuiltInNumberFormat } from '@stamhoofd/excel-writer';
import { ExcelExportType, getPaymentProviderName } from '@stamhoofd/structures';
import type { Settlement } from '@stamhoofd/structures/settlements/Settlement.js';
import { getSettlementStatusName } from '@stamhoofd/structures/settlements/SettlementStatus.js';
import { ExportToExcelEndpoint } from '../endpoints/global/files/ExportToExcelEndpoint.js';
import { GetSettlementsEndpoint } from '../endpoints/organization/dashboard/settlements/GetSettlementsEndpoint.js';

ExportToExcelEndpoint.loaders.set(ExcelExportType.Settlements, {
    fetch: async (requestQuery) => await GetSettlementsEndpoint.buildData(requestQuery),
    getSheets: () => [
        {
            id: 'settlements',
            name: $t('Uitbetalingen'),
            columns: getColumns(),
        },
    ],
});

function getColumns(): XlsxTransformerConcreteColumn<Settlement>[] {
    return [
        {
            id: 'settledAt',
            name: $t('Datum'),
            width: 16,
            getValue: (settlement: Settlement) => ({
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
            name: $t('Mededeling'),
            width: 40,
            getValue: (settlement: Settlement) => ({
                value: settlement.reference,
            }),
        },
        {
            id: 'provider',
            name: $t('Betaalprovider'),
            width: 20,
            getValue: (settlement: Settlement) => ({
                value: getPaymentProviderName(settlement.provider),
            }),
        },
        {
            id: 'amount',
            name: $t('Bedrag'),
            width: 16,
            getValue: (settlement: Settlement) => getPriceCell(settlement.amount),
        },
        {
            id: 'status',
            name: $t('Status'),
            width: 20,
            getValue: (settlement: Settlement) => ({
                value: getSettlementStatusName(settlement.status),
            }),
        },
        {
            id: 'unexplainedAmount',
            name: $t('Verschil'),
            width: 16,
            getValue: (settlement: Settlement) => getPriceCell(settlement.unexplainedAmount),
        },
        {
            id: 'externalId',
            name: $t('ID bij betaalprovider'),
            width: 35,
            getValue: (settlement: Settlement) => ({
                value: settlement.externalId,
            }),
        },
    ];
}

function getPriceCell(price: number) {
    return {
        value: price / 1_0000,
        style: {
            numberFormat: {
                id: XlsxBuiltInNumberFormat.Currency2DecimalWithRed,
            },
        },
    };
}
