import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { ChargeRequest, CountFilteredRequest, LimitedFilteredRequest } from '@stamhoofd/structures';

import { QueueHandler } from '@stamhoofd/queues';
import { Context } from '../../../helpers/Context.js';
import { fetchToAsyncIterator } from '../../../helpers/fetchToAsyncIterator.js';
import { MemberCharger } from '../../../helpers/MemberCharger.js';
import { GetRegistrationsEndpoint } from '../../global/registration/GetRegistrationsEndpoint.js';
import { ChargeMembersEndpoint } from '../members/ChargeMembersEndpoint.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = ChargeRequest;
type ResponseBody = undefined;

export class ChargeRegistrationsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ChargeRequest as Decoder<ChargeRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/charge-registrations', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const body = request.body;

        await Context.authenticate();

        if (!(await Context.auth.canManagePayments(organization.id))) {
            throw Context.auth.error();
        }

        ChargeMembersEndpoint.throwIfInvalidBody(body);

        const queue = { queue: 'charge-registrations', id: organization.id } as const;

        if (QueueHandler.isRunning(queue)) {
            throw new SimpleError({
                code: 'charge_pending',
                message: 'Charge registrations already pending',
                human: $t('%Cu'),
            });
        }

        await QueueHandler.schedule({
            ...queue,
            handler: async () => {
                const query = await GetRegistrationsEndpoint.buildQuery(
                    new CountFilteredRequest({ filter: body.filter, search: body.search }),
                    PermissionLevel.Write,
                );
                ChargeMembersEndpoint.throwIfUnexpectedCount(body, await query.count());

                const dataGenerator = fetchToAsyncIterator(
                    new LimitedFilteredRequest({
                        filter: body.filter,
                        search: body.search,
                        limit: 100,
                    }),
                    {
                        fetch: (request) =>
                            GetRegistrationsEndpoint.buildData(request, PermissionLevel.Write),
                    },
                );

                const chargedMemberIds = new Set<string>();

                for await (const data of dataGenerator) {
                    for (const registration of data.registrations) {
                        const memberId = registration.member.id;

                        // only charge members once
                        if (!chargedMemberIds.has(memberId)) {
                            chargedMemberIds.add(memberId);
                            await MemberCharger.charge({
                                chargingOrganizationId: organization.id,
                                memberToCharge: registration.member,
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
                    }
                }
            },
        });

        return new Response(undefined);
    }
}
