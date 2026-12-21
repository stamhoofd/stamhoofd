import type { XlsxTransformerSheet } from '@stamhoofd/excel-writer';
import { toTransformerColumn } from '@stamhoofd/frontend-excel-export/toTransformerColumn';
import type { PrivateOrderWithTickets } from '@stamhoofd/structures';
import type { getOrdersSelectableXlsxTransformerSheets } from './getOrdersSelectableXlsxTransformerSheets';

/**
 * Convert the sheets to the format of `@stamhoofd/excel-writer`, so the export
 * can be generated with the same code as the backend Excel exports.
 */
export function getOrdersXlsxTransformerSheets(sheets: ReturnType<typeof getOrdersSelectableXlsxTransformerSheets>): XlsxTransformerSheet<PrivateOrderWithTickets[], unknown>[] {
    return sheets.map(sheet => ({
        id: sheet.id,
        name: sheet.name,
        transform: sheet.transform,
        columns: sheet.expandableColumns.map(group => toTransformerColumn(group)),
    }));
}
