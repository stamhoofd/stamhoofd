import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    NumberDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { VATExcemptReason } from '../BalanceItem.js';
import { StamhoofdFilterDecoder } from '../filters/FilteredRequest.js';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';

export class ChargeRequest extends AutoEncoder {
    @field({ decoder: StringDecoder, field: 'description' })
    @field({ decoder: StringDecoder, field: 'name', version: 416 })
    name: string;

    @field({ decoder: StringDecoder, nullable: true, version: 416 })
    description: string | null = null;

    @field({ decoder: NumberDecoder })
    price: number;

    @field({ decoder: NumberDecoder, nullable: true })
    amount: number | null;

    @field({ decoder: IntegerDecoder, nullable: true, version: 416 })
    VATPercentage: number | null = null;

    @field({ decoder: BooleanDecoder, version: 416 })
    VATIncluded = true;

    @field({ decoder: new EnumDecoder(VATExcemptReason), nullable: true, version: 416 })
    VATExcempt: VATExcemptReason | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    dueAt: Date | null = null;

    @field({ decoder: DateDecoder, nullable: true })
    createdAt: Date | null = null;

    @field({ decoder: StamhoofdFilterDecoder, nullable: true })
    filter: StamhoofdFilter | null = null;

    @field({ decoder: StringDecoder, nullable: true, ...NextVersion })
    search: string | null = null;

    /**
     * The number of rows the user confirmed. The server charges nobody if the filter and search match a different number.
     * Null for clients that do not send it yet: those are refused.
     */
    @field({ decoder: IntegerDecoder, nullable: true, ...NextVersion })
    expectedCount: number | null = null;
}
