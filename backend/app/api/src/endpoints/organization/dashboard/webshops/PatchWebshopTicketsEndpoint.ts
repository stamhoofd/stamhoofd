import type { AutoEncoderPatchType, Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
import { Ticket, Token, Webshop } from '@stamhoofd/models';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { TicketPrivate } from '@stamhoofd/structures';

import { Context } from '../../../../helpers/Context.js';

type Params = { id: string };
type Query = undefined;
type Body = AutoEncoderPatchType<TicketPrivate>[];
type ResponseBody = TicketPrivate[];

export class PatchWebshopTicketsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new ArrayDecoder(
        TicketPrivate.patchType() as Decoder<AutoEncoderPatchType<TicketPrivate>>,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/webshop/@id/tickets/private', {
            id: String,
        });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        // Fast throw first (more in depth checking for patches later)
        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        if (request.body.length == 0) {
            return new Response([]);
        }

        const webshop = await Webshop.getByID(request.params.id);
        if (
            !webshop ||
            !(await Context.auth.canAccessWebshopTickets(webshop, PermissionLevel.Write))
        ) {
            throw Context.auth.notFoundOrNoAccess($t('%FU'));
        }

        const tickets: Ticket[] = [];
        const errors = new SimpleErrors();

        for (const patch of request.body) {
            const model = await Ticket.getByID(patch.id);
            if (!model || model.webshopId !== webshop.id) {
                errors.addError(
                    new SimpleError({
                        code: 'ticket_not_found',
                        field: patch.id,
                        message: 'Ticket with id ' + patch.id + ' does not exist',
                    }),
                );
                continue;
            }

            if (patch.scannedAt !== undefined) {
                model.scannedAt = patch.scannedAt;
            }

            if (patch.scannedBy !== undefined) {
                model.scannedBy = patch.scannedBy;
            }

            const storedUpdatedAt = model.updatedAt;
            if (!(await model.save())) {
                // Nothing changed, but save() already moved updatedAt. Return the stored one, because devices ignore
                // versions with an older updatedAt.
                model.updatedAt = storedUpdatedAt;
            }

            tickets.push(model);
        }

        errors.throwIfNotEmpty();
        return new Response(tickets.map((ticket) => TicketPrivate.create(ticket)));
    }
}
