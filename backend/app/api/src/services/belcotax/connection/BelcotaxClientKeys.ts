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

    /**
     * Our own public key and those of the other environments: all environments share one client
     * at FOD, which picks the key by the `kid` of the client assertion.
     */
    static async getJwks(): Promise<{ keys: jose.JWK[] }> {
        const keys = new Map<string, jose.JWK>();

        const key = await this.get();
        if (key) {
            keys.set(key.kid, key.publicJwk);
        }

        const publicKeys: unknown = STAMHOOFD.BELCOTAX_PUBLIC_KEYS ?? [];
        if (!Array.isArray(publicKeys) || !publicKeys.every((jwk) => this.isRsaKey(jwk))) {
            throw new Error('BELCOTAX_PUBLIC_KEYS has to be a list of RSA keys in JWK format');
        }
        for (const jwk of publicKeys) {
            const publicJwk = await this.toPublicJwk(jwk);
            if (!keys.has(publicJwk.kid)) {
                keys.set(publicJwk.kid, publicJwk);
            }
        }

        return { keys: [...keys.values()] };
    }

    private static isRsaKey(jwk: unknown): jwk is jose.JWK & { n: string; e: string } {
        return (
            typeof jwk === 'object' &&
            jwk !== null &&
            'kty' in jwk &&
            jwk.kty === 'RSA' &&
            'n' in jwk &&
            typeof jwk.n === 'string' &&
            'e' in jwk &&
            typeof jwk.e === 'string'
        );
    }

    private static async toPublicJwk(
        jwk: jose.JWK & { n: string; e: string },
    ): Promise<jose.JWK & { kid: string }> {
        const kid =
            jwk.kid ?? (await jose.calculateJwkThumbprint({ kty: 'RSA', n: jwk.n, e: jwk.e }));

        // Only the public members we know: a private member must never end up in the JWKS
        return { kty: 'RSA', n: jwk.n, e: jwk.e, kid, alg: this.alg, use: 'sig' };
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

        // Without the private part (d) the public key would still be published, but signing fails later
        if (!this.isRsaKey(privateJwk) || !privateJwk.d) {
            throw new Error('BELCOTAX_PRIVATE_KEY has to be a private RSA key in JWK format');
        }

        const publicJwk = await this.toPublicJwk(privateJwk);

        return {
            privateKey: (await jose.importJWK(
                { ...privateJwk, alg: this.alg },
                this.alg,
            )) as jose.KeyLike,
            publicJwk,
            kid: publicJwk.kid,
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
