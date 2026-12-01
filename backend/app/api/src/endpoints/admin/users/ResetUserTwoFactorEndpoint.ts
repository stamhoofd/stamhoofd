import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';

import { Context } from '../../../helpers/Context.js';
import { UserAccountService } from '../../../services/UserAccountService.js';

type Params = { id: string };
type Query = undefined;
type Body = undefined;
type ResponseBody = UserAccount;

/**
 * Removes every two-factor method (recovery codes included) of another user.
 */
export class ResetUserTwoFactorEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/admin/users/@id/reset-two-factor', {
            id: String,
        });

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
                message: 'You cannot reset your own two-factor authentication here',
                human: $t(
                    'Je kan je eigen tweestapsverificatie hier niet wissen. Beheer die via de instellingen van je account.',
                ),
            });
        }

        const user = await UserAccountService.getByID(request.params.id);

        await UserAccountService.resetTwoFactor(user, admin);

        const [structure] = await UserAccountService.getStructures([user]);
        return new Response(structure);
    }
}
