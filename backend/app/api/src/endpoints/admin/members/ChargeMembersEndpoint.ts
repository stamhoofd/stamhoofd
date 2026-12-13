import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { ChargeRequest, LimitedFilteredRequest } from '@stamhoofd/structures';

import { QueueHandler } from '@stamhoofd/queues';
import { Context } from '../../../helpers/Context.js';
import { fetchToAsyncIterator } from '../../../helpers/fetchToAsyncIterator.js';
import { MemberCharger } from '../../../helpers/MemberCharger.js';
import { GetMembersEndpoint } from '../../global/members/GetMembersEndpoint.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = ChargeRequest;
type ResponseBody = undefined;

export class ChargeMembersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = ChargeRequest as Decoder<ChargeRequest>;

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/charge-members', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    static throwIfInvalidBody(body: Body) {
        if (!body.name?.trim()?.length) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid name',
                human: $t('%Cr'),
                field: 'name',
            });
        }

        if (!body.price) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid price',
                human: $t('%Cs'),
                field: 'price',
            });
        }

        if (body.amount === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid amount',
                human: $t('%Ct'),
                field: 'amount',
            });
        }
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        const body = request.body;

        await Context.authenticate();

        if (!(await Context.auth.canManagePayments(organization.id))) {
            throw Context.auth.error();
        }

        ChargeMembersEndpoint.throwIfInvalidBody(body);

        const queue = { queue: 'charge-members', id: organization.id } as const;

        if (QueueHandler.isRunning(queue)) {
            throw new SimpleError({
                code: 'charge_pending',
                message: 'Charge members already pending',
                human: $t('%Cu'),
            });
        }

        await QueueHandler.schedule({
            ...queue,
            handler: async () => {
                const dataGenerator = fetchToAsyncIterator(
                    new LimitedFilteredRequest({
                        filter: body.filter,
                        limit: 100,
                    }),
                    {
                        fetch: (request) =>
                            GetMembersEndpoint.buildData(request, PermissionLevel.Write),
                    },
                );

                for await (const data of dataGenerator) {
                    await MemberCharger.chargeMany({
                        chargingOrganizationId: organization.id,
                        membersToCharge: data.members,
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
