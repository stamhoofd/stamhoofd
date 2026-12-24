import { EmailAddress } from '@stamhoofd/email';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
import { getDashboardUnsubscribeUrl } from '../../../helpers/EmailBuilder.js';

type Params = Record<string, never>;
type Query = undefined;
type Body = undefined;
type ResponseBody = undefined;

/**
 * The https link in the List-Unsubscribe header of our emails.
 *
 * - POST: one-click unsubscribe (RFC 8058). Mail clients such as Gmail send this when the recipient clicks their own unsubscribe button.
 * - GET: some mail clients open the link in a browser. This never unsubscribes, but redirects to the unsubscribe page of the dashboard.
 *
 * The parameters are read from the url without a decoder, so the link does not need an API version.
 */
export class OneClickUnsubscribeEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST' && request.method !== 'GET') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/email/unsubscribe', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const query = request.request.query as Record<string, unknown>;
        const id = typeof query.id === 'string' ? query.id : '';
        const token = typeof query.token === 'string' ? query.token : '';
        const type = query.type === undefined ? 'all' : query.type;

        if (type !== 'all' && type !== 'marketing') {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid type',
                field: 'type',
                statusCode: 400,
            });
        }

        if (request.method === 'GET') {
            const locale =
                typeof query.locale === 'string' && /^[a-z]{2}-[A-Z]{2}$/.test(query.locale)
                    ? query.locale
                    : null;

            const response = new Response(undefined);
            response.status = 302;
            response.headers['location'] = getDashboardUnsubscribeUrl({ id, token, type, locale });
            return response;
        }

        // The body (List-Unsubscribe=One-Click) is not checked: the token is what proves the request comes from the recipient
        const email =
            id.length >= 10 && token.length >= 10 ? await EmailAddress.getByID(id) : undefined;
        if (!email || email.token !== token) {
            throw new SimpleError({
                code: 'invalid_fields',
                message: 'Invalid token or id',
                statusCode: 400,
            });
        }

        if (type === 'all') {
            email.unsubscribedAll = true;
        } else {
            email.unsubscribedMarketing = true;
        }
        await email.save();

        return new Response(undefined);
    }
}
