import * as jose from 'jose';

import { BelcotaxConfig } from './BelcotaxConfig.js';

type LoadedKey = { privateKey: jose.KeyLike; publicJwk: jose.JWK; kid: string };

/**
 * The key that signs our client assertion (private_key_jwt). FOD fetches the public part from
 * our JWKS URL to check it.
 */
export class BelcotaxClientKeys {
    static readonly alg = 'RS256';

    private static loaded: Promise<LoadedKey | null> | null = null;

    static reset() {
        this.loaded = null;
    }

    static async get(): Promise<LoadedKey | null> {
        if (!this.loaded) {
            this.loaded = this.load().catch((e) => {
                this.loaded = null;
                throw e;
            });
        }
        return await this.loaded;
    }

    static async getJwks(): Promise<{ keys: jose.JWK[] }> {
        const key = await this.get();
        return { keys: key ? [key.publicJwk] : [] };
    }

    private static async load(): Promise<LoadedKey | null> {
        let privateJwk = STAMHOOFD.BELCOTAX_PRIVATE_KEY;

        if (!privateJwk) {
            // Development gets the key of the local realm from `stam`; tests mock the other side
            if (STAMHOOFD.environment !== 'test') {
                return null;
            }
            const { privateKey } = await jose.generateKeyPair(this.alg, { extractable: true });
            privateJwk = await jose.exportJWK(privateKey);
        }

        if (privateJwk.kty !== 'RSA' || !privateJwk.n || !privateJwk.e) {
            throw new Error('BELCOTAX_PRIVATE_KEY has to be an RSA key in JWK format');
        }

        const kid =
            privateJwk.kid ??
            (await jose.calculateJwkThumbprint({
                kty: privateJwk.kty,
                n: privateJwk.n,
                e: privateJwk.e,
            }));

        return {
            privateKey: (await jose.importJWK(
                { ...privateJwk, alg: this.alg },
                this.alg,
            )) as jose.KeyLike,
            // Only the public members we know: a private member must never end up in the JWKS
            publicJwk: {
                kty: privateJwk.kty,
                n: privateJwk.n,
                e: privateJwk.e,
                kid,
                alg: this.alg,
                use: 'sig',
            },
            kid,
        };
    }

    /**
     * RFC 7523 client assertion in the exact shape FOD documents (§4.3.1.1): `typ` and `kid` in the
     * header, a single `aud` string (the token endpoint) and an expiry below 30 minutes.
     */
    static async createClientAssertion(audience: string): Promise<string> {
        const key = await this.get();
        if (!key) {
            throw BelcotaxConfig.notConfiguredError();
        }
        const clientId = BelcotaxConfig.clientId;

        return await new jose.SignJWT({})
            .setProtectedHeader({ alg: this.alg, typ: 'JWT', kid: key.kid })
            .setIssuer(clientId)
            .setSubject(clientId)
            .setAudience(audience)
            .setIssuedAt()
            .setExpirationTime('5m')
            .setJti(crypto.randomUUID())
            .sign(key.privateKey);
    }
}
