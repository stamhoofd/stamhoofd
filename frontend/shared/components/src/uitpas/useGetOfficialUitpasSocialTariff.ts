import { SimpleError } from '@stamhoofd/common-errors';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { UitpasPriceCheckRequest, UitpasPriceCheckResponse } from '@stamhoofd/structures';
import { useContext } from '#hooks/useContext.ts';
import type { Decoder } from '@stamhoofd/common-encoding';

export function useGetOfficialUitpasSocialTariff() {
    const owner = useRequestOwner();
    const context = useContext();
    const getOfficialUitpasSocialTariff = async (uitpasEventUrl: string, basePrice: number): Promise<number> => {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: '/uitpas',
            owner: owner,
            shouldRetry: true,
            body: UitpasPriceCheckRequest.create({
                basePrice: basePrice,
                reducedPrice: null,
                uitpasNumbers: null,
                uitpasEventUrl: uitpasEventUrl,
            }),
            decoder: UitpasPriceCheckResponse as Decoder<UitpasPriceCheckResponse>,
        });
        const reducedPrices = response.data.prices;
        if (reducedPrices.length < 1) {
            throw new SimpleError({
                code: 'invalid_social_tariff',
                message: 'No social tariff found received uitpas event',
                human: $t('%1C4'),
            });
        } else if (reducedPrices.length > 1) {
            console.warn('Received multiple reduced prices for uitpas social tariff', reducedPrices);
        }

        return reducedPrices[0];
    };

    return {
        getOfficialUitpasSocialTariff,
    };
}
