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
        if (body.expectedCount === null) {
            // Older clients also drop the search, so they would charge more rows than the user selected
            throw new SimpleError({
                code: 'client_update_required',
                statusCode: 400,
                message: 'The confirmed number of rows is required to charge',
                human: $t('%G8'),
            });
        }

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

    /**
     * The count has to use the same query and permission level as the charge.
     */
    static throwIfUnexpectedCount(body: Body, count: number) {
        if (count !== body.expectedCount) {
            throw new SimpleError({
                code: 'charge_count_changed',
                message: `Expected to charge ${body.expectedCount} rows, but found ${count}`,
                human: $t(
                    'Er werd niets aangerekend: je bevestigde er {expectedCount}, maar nu zijn het er {count}. De selectie is ondertussen gewijzigd, of je hebt niet overal schrijfrechten. Kijk het aantal na en bevestig opnieuw.',
                    { expectedCount: String(body.expectedCount), count: count.toString() },
                ),
                meta: { count },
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
                const query = await GetMembersEndpoint.buildQuery(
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
