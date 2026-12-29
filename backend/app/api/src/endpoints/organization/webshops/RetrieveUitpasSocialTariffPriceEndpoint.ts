import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import type { Organization } from '@stamhoofd/models';
import { UitpasPriceCheckRequest, UitpasPriceCheckResponse } from '@stamhoofd/structures';

import type { Decoder } from '@stamhoofd/common-encoding';
import { Context } from '../../../helpers/Context.js';
import { throwIfTooManyUitpasNumbers } from '../../../services/uitpas/checkUitpasNumbers.js';
import { uitpasNumberIPLimiter } from '../../../services/uitpas/uitpasNumberLimiter.js';
import { UitpasService } from '../../../services/uitpas/UitpasService.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = UitpasPriceCheckRequest;
type ResponseBody = UitpasPriceCheckResponse;

export class RetrieveUitpasSocialTariffPricesEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    bodyDecoder = UitpasPriceCheckRequest as Decoder<UitpasPriceCheckRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/uitpas', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        if (request.body.uitpasEventUrl) {
            // OFFICIAL FLOW
            if (!request.body.uitpasNumbers) {
                // STATIC CHECK
                // request shouldn't include a reduced price

                // this call should be authenticated, as it is done from the webshop settings
                const organization = await Context.setOrganizationScope({ willAuthenticate: true });
                await Context.authenticate();
                if (!(await Context.auth.hasSomeAccess(organization.id))) {
                    throw Context.auth.error();
                }
                const reducedPrice = await UitpasService.getSocialTariffForEvent(
                    organization.id,
                    request.body.basePrice,
                    request.body.uitpasEventUrl,
                );
                const uitpasPriceCheckResponse = UitpasPriceCheckResponse.create({
                    prices: [reducedPrice], // Convert to cents
                });
                return new Response(uitpasPriceCheckResponse);
            } else {
                // OFFICIAL FLOW with an UiTPAS number
                // request should include a reduced price (estimate by the frontend)
                const organization = await Context.setOrganizationScope({
                    willAuthenticate: false,
                });
                const isAdmin = await this.checkLimits(request, organization);
                const { basePrice, basePrices } = request.body;
                // An administrator can edit an order that already uses the tariff. Saving the order checks this.
                const registered = isAdmin
                    ? await UitpasService.getRegisteredNumbers(
                          organization.id,
                          request.body.uitpasNumbers,
                          request.body.uitpasEventUrl,
                      )
                    : [];
                const reducedPrices = await UitpasService.getSocialTariffForUitpasNumbers(
                    organization.id,
                    request.body.uitpasNumbers.map((uitpasNumber, i) => {
                        const price = basePrices?.[i] ?? basePrice;
                        const rows = registered.filter((row) => row.uitpasNumber === uitpasNumber);
                        return {
                            uitpasNumber,
                            basePrice: price,
                            registered: rows.find((row) => row.basePrice === price) ?? rows[0],
                        };
                    }),
                    request.body.uitpasEventUrl,
                ); // Throws if invalid
                const uitpasPriceCheckResponse = UitpasPriceCheckResponse.create({
                    prices: reducedPrices.map((price) => price.price), // ignore tariff id's here
                });
                return new Response(uitpasPriceCheckResponse);
            }
        } else {
            // NON-OFFICIAL FLOW
            // request should include UiTPAS-numbers, reduced price AND base price
            if (request.body.reducedPrice === null) {
                throw new SimpleError({
                    code: 'missing_reduced_price',
                    message: 'Reduced price must be provided for non-official flow.',
                    human: $t('%188'),
                });
            }
            const reducedPrice = request.body.reducedPrice;
            if (!request.body.uitpasNumbers) {
                throw new SimpleError({
                    code: 'missing_uitpas_numbers',
                    message: 'Uitpas numbers must be provided for non-official flow.',
                    human: $t('%189'),
                });
            }
            const organization = await Context.setOrganizationScope({ willAuthenticate: false });
            await this.checkLimits(request, organization);
            await UitpasService.checkUitpasNumbers(organization.id, request.body.uitpasNumbers); // Throws if invalid
            const uitpasPriceCheckResponse = UitpasPriceCheckResponse.create({
                prices: request.body.uitpasNumbers.map((_) => reducedPrice), // All reduced prices are the same in this non-official flow
            });
            return new Response(uitpasPriceCheckResponse);
        }
    }

    /**
     * @returns Whether the user is an administrator, who has no limits: older orders can have more numbers
     */
    private async checkLimits(
        request: DecodedRequest<Params, Query, Body>,
        organization: Organization,
    ): Promise<boolean> {
        const { user } = await Context.optionalAuthenticate({ allowWithoutAccount: true });
        if (user && (await Context.auth.hasSomeAccess(organization.id))) {
            return true;
        }
        const amount = request.body.uitpasNumbers?.length ?? 0;
        throwIfTooManyUitpasNumbers(amount);
        uitpasNumberIPLimiter.track(request.request.getIP(), amount);
        return false;
    }
}
