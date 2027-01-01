import { durations } from './durations.js';
import { SimpleError } from '@stamhoofd/common-errors';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import type { KeyLike } from 'jose';
import { importJWK, jwtVerify, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';

const algorithm = 'EdDSA';

/** A visitor keeps the same cart when the webshop is opened again. */
const sessionDuration = `${durations.session} seconds`;

/** The proof outlives the timer: whether something is still reserved is only decided in the database. */
const proofDuration = '1 hour';

/** Loaded once per process. */
let keys: Promise<{ privateKey: KeyLike; publicKey: KeyLike }> | undefined;

async function importKeys() {
    const [privateKey, publicKey] = await Promise.all([
        importJWK(STAMHOOFD.RESERVATIONS_PRIVATE_KEY, algorithm),
        importJWK(STAMHOOFD.RESERVATIONS_PUBLIC_KEY, algorithm),
    ]);
    if (privateKey instanceof Uint8Array || publicKey instanceof Uint8Array) {
        throw new Error('The keys of the reservations service have to be Ed25519 keys');
    }
    return { privateKey, publicKey };
}

function getKeys() {
    keys ??= importKeys();
    return keys;
}

/**
 * Call this before the first visitor arrives: with wrong keys, every session would look expired.
 *
 * @throws when a key is missing or the keys do not belong together.
 */
export async function checkKeys() {
    const { publicKey } = await getKeys();
    await jwtVerify(await createSessionToken('check'), publicKey, { algorithms: [algorithm] });
}

async function sign(
    audience: 'session' | 'proof',
    subject: string,
    saleId: string,
    duration: string,
) {
    const { privateKey } = await getKeys();
    return await new SignJWT({ sale: saleId })
        .setProtectedHeader({ alg: algorithm })
        .setAudience(audience)
        .setSubject(subject)
        .setExpirationTime(duration)
        .sign(privateKey);
}

export async function createSessionToken(saleId: string): Promise<string> {
    return await sign('session', randomUUID(), saleId, sessionDuration);
}

export async function createProof(saleId: string, reservationId: string): Promise<string> {
    return await sign('proof', reservationId, saleId, proofDuration);
}

/**
 * The visitor that sends this request.
 *
 * @throws `invalid_session` when the token is missing, expired or from another webshop. The browser
 * then starts a new session.
 */
export async function getSessionId(
    request: DecodedRequest<{ saleId: string }, unknown, unknown>,
): Promise<string> {
    const token = getBearerToken(request.request);
    const { publicKey } = await getKeys();
    try {
        if (token) {
            const { payload } = await jwtVerify(token, publicKey, {
                algorithms: [algorithm],
                audience: 'session',
            });
            if (payload.sub && payload.sale === request.params.saleId) {
                return payload.sub;
            }
        }
    } catch {
        // Not signed by us, or expired
    }
    throw new SimpleError({
        code: 'invalid_session',
        message: 'Invalid session token',
        statusCode: 401,
    });
}

function getBearerToken(request: Request): string | undefined {
    return /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
}
