import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';

import { Context } from '../../../helpers/Context.js';
import { UserAccountService } from '../../../services/UserAccountService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = undefined;

/**
 * Deletes an account and everything that only exists for the account itself (sessions,
 * two-factor methods, links with members...). Members, orders, payments and balance items stay.
 */
export class DeleteUserAccountEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'DELETE') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/users/@id', { id: String });

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const { user: admin } = await Context.authenticateFresh();

        if (!Context.auth.hasPlatformFullAccess()) {
            throw Context.auth.error();
        }

        if (admin.id === request.params.id) {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'You cannot delete your own account',
                human: $t('%FE'),
            });
        }

        const user = await UserAccountService.getByID(request.params.id);

        await UserAccountService.delete(user);

        return new Response(undefined);
    }
}
