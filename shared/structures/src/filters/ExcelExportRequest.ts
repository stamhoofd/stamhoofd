import { ArrayDecoder, AutoEncoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { LimitedFilteredRequest } from './FilteredRequest.js';

export enum ExcelExportType {
    Payments = 'payments',
    Members = 'members',
    Registrations = 'registrations',
    Organizations = 'organizations',
    ReceivableBalances = 'receivable-balances',
    EventNotifications = 'event-notifications',
    BalanceItems = 'BalanceItems',
    /**
     * One payment paying one part of one balance item, which is where money that is spread over
     * several payments or that paid for several things at once lives.
     */
    BalanceItemPayments = 'balance-item-payments',
    PlatformMemberships = 'platform-memberships',
    WebshopDiscountCodes = 'webshop-discount-codes',
    Settlements = 'settlements',
}

export class ExcelSheetColumnFilter extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder })
    name: string;

    @field({ decoder: StringDecoder, nullable: true, optional: true })
    category?: string | null = null;
}

export class ExcelSheetFilter extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder, version: 345 })
    name: string = '';

    @field({
        decoder: new ArrayDecoder(ExcelSheetColumnFilter),
        version: 345,
        upgrade: (old: string[]) =>
            old.map((id) => ExcelSheetColumnFilter.create({ id, name: '' })),
    })
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    columns: ExcelSheetColumnFilter[] = [];
}

/**
 * Which sheets and columns to include in the excel file
 */
export class ExcelWorkbookFilter extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(ExcelSheetFilter) })
    sheets: ExcelSheetFilter[] = [];
}

export class ExcelExportRequest extends AutoEncoder {
    @field({ decoder: LimitedFilteredRequest })
    filter: LimitedFilteredRequest;

    @field({ decoder: ExcelWorkbookFilter })
    workbookFilter: ExcelWorkbookFilter;

    /**
     * File name to use for the excel file, without extension.
     */
    @field({ decoder: StringDecoder, nullable: true, version: 399 })
    title: string | null = null;
}

export class ExcelExportResponse extends AutoEncoder {
    /**
     * Contains a file id which can be used to download the file
     *
     * If this is null, the file will be sent via e-mail
     */
    @field({ decoder: StringDecoder, nullable: true })
    url: string | null = null;
}
