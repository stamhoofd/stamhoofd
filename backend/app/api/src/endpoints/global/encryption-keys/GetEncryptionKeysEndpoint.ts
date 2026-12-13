import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { EncryptionKey } from '@stamhoofd/models';
import type { EncryptionKey as EncryptionKeyStruct } from '@stamhoofd/structures';

import { Context } from '../../../helpers/Context.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = undefined;
type ResponseBody = EncryptionKeyStruct[];

/**
 * The security keys of the organization in scope, or of the platform when there is no organization
 */
export class GetEncryptionKeysEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/encryption-keys', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(_: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        await Context.authenticate();

        const allowed = organization
            ? await Context.auth.hasFullAccess(organization.id)
            : Context.auth.hasPlatformFullAccess();
        if (!allowed) {
            throw Context.auth.error();
        }

        const keys = await EncryptionKey.getFor(organization?.id ?? null);
        return new Response(keys.map((key) => key.getStructure()));
    }
}
