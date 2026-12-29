import { AutoEncoder, field, IntegerDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import { upgradePriceFrom2To4DecimalPlaces } from '../upgradePriceFrom2To4DecimalPlaces.js';

export class UitpasNumberAndPrice extends AutoEncoder {
    @field({ decoder: StringDecoder })
    uitpasNumber: string;

    @field({ decoder: IntegerDecoder })
    @field({ ...upgradePriceFrom2To4DecimalPlaces })
    price: number;

    /**
     * The price without social tariff, including options and seat, that UiTPAS calculated `price` for.
     * Null when `price` is only the social tariff of the base price.
     */
    @field({ decoder: IntegerDecoder, nullable: true, ...NextVersion })
    regularPrice: number | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    uitpasTariffId: string | null = null;
}
