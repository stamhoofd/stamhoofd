import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { UitpasNumberDetails, UitpasNumbersGetDetailsRequest } from '@stamhoofd/structures';

import type { Decoder } from '@stamhoofd/common-encoding';
import { isSimpleError, isSimpleErrors, SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { uitpasApiResponseToSocialTariff } from '../../../helpers/updateMemberDetailsUitpasNumber.js';
import { throwIfInvalidUitpasNumber } from '../../../services/uitpas/checkUitpasNumbers.js';
import { uitpasNumberIPLimiter } from '../../../services/uitpas/uitpasNumberLimiter.js';
import { UitpasService } from '../../../services/uitpas/UitpasService.js';

type Params = Record<string, never>;
type Query = UitpasNumbersGetDetailsRequest;
type Body = undefined;
type ResponseBody = UitpasNumberDetails[];

/**
 * Get the details such as the social tariff for a list of uitpas numbers.
 */
export class GetUitpasNumberDetailsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    queryDecoder = UitpasNumbersGetDetailsRequest as Decoder<UitpasNumbersGetDetailsRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/uitpas/details', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const uitpasNumbers: string[] = request.query.uitpasNumbers;
        if (uitpasNumbers.length > 5) {
            throw new SimpleError({
                code: 'maximum_limit',
                message: 'Please only request up to 5 numbers at the same time',
            });
        }

        uitpasNumberIPLimiter.track(request.request.getIP(), uitpasNumbers.length);

        const results: UitpasNumberDetails[] = [];
        const simpleErrors = new SimpleErrors();

        for (let i = 0; i < uitpasNumbers.length; i++) {
            const uitpasNumber = uitpasNumbers[i];

            try {
                throwIfInvalidUitpasNumber(uitpasNumber);
                const result = await UitpasService.getPassByUitpasNumber(uitpasNumber);
                const socialTariff = uitpasApiResponseToSocialTariff(result);
                socialTariff.endDate = null; // Personal, and anyone can request this
                results.push(
                    UitpasNumberDetails.create({
                        uitpasNumber,
                        socialTariff,
                    }),
                );
            } catch (error) {
                if (isSimpleError(error) || isSimpleErrors(error)) {
                    error.addNamespace(i.toString());
                    error.addNamespace('uitpasNumbers');
                    simpleErrors.addError(error);
                } else {
                    throw error;
                }
            }
        }

        simpleErrors.throwIfNotEmpty();

        return new Response(results);
    }
}
