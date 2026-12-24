import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { ChargeRequest, CountFilteredRequest, LimitedFilteredRequest } from '@stamhoofd/structures';

import { QueueHandler } from '@stamhoofd/queues';
import { Context } from '../../../helpers/Context.js';
import { fetchToAsyncIterator } from '../../../helpers/fetchToAsyncIterator.js';
import { OrganizationCharger } from '../../../helpers/OrganizationCharger.js';
import { GetOrganizationsEndpoint } from './GetOrganizationsEndpoint.js';
import { ChargeMembersEndpoint } from '../members/ChargeMembersEndpoint.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = ChargeRequest;
type ResponseBody = undefined;

export class ChargeOrganizationsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ChargeRequest as Decoder<ChargeRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/charge-organizations', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        const body = request.body;
        ChargeMembersEndpoint.throwIfInvalidBody(body);

        const queue = { queue: 'charge-organizations' } as const;

        if (QueueHandler.isRunning(queue)) {
            throw new SimpleError({
                code: 'charge_pending',
                message: 'Charge organizations already pending',
                human: $t('%Cu'),
            });
        }

        await QueueHandler.schedule({
            ...queue,
            handler: async () => {
                const query = await GetOrganizationsEndpoint.buildQuery(
                    new CountFilteredRequest({ filter: body.filter, search: body.search }),
                );
                ChargeMembersEndpoint.throwIfUnexpectedCount(body, await query.count());

                const dataGenerator = fetchToAsyncIterator(
                    new LimitedFilteredRequest({
                        filter: body.filter,
                        search: body.search,
                        limit: 100,
                    }),
                    {
                        fetch: (request) => GetOrganizationsEndpoint.buildData(request),
                    },
                );

                for await (const data of dataGenerator) {
                    await OrganizationCharger.chargeMany({
                        chargingOrganizationId: organization.id,
                        organizationsToCharge: data,
                        price: body.price,
                        amount: body.amount ?? 1,
                        name: body.name,
                        description: body.description,
                        VATPercentage: body.VATPercentage,
                        VATIncluded: body.VATIncluded,
                        VATExcempt: body.VATExcempt,
                        dueAt: body.dueAt,
                        createdAt: body.createdAt,
                    });
                }
            },
        });

        return new Response(undefined);
    }
}
