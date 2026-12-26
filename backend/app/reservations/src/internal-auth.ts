import { verifyInternalSignature } from '@stamhoofd/backend-env';
import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest } from '@stamhoofd/node-endpoints';

const maximumAge = 60 * 1000;

/**
 * Only the API can use the internal routes. It signs the method, path, time and body with the
 * secret key both of them have, see `ReservationsClient` in the API.
 */
export async function assertInternalRequest(
    request: DecodedRequest<unknown, unknown, unknown>,
): Promise<void> {
    const { headers, method, url } = request.request;
    const signature = headers['x-signature'];
    const timestamp = headers['x-timestamp'];
    const body = method === 'GET' ? '' : await request.request.body;

    if (
        typeof signature !== 'string' ||
        typeof timestamp !== 'string' ||
        !(Math.abs(Date.now() - Number(timestamp)) < maximumAge) ||
        !verifyInternalSignature(signature, 'reservations', method, url, timestamp, body)
    ) {
        throw new SimpleError({
            code: 'invalid_signature',
            message: 'Invalid signature',
            statusCode: 401,
        });
    }
}
