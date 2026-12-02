import { Request } from '@stamhoofd/node-endpoints';
import { TestUtils } from '@stamhoofd/test-utils';
import * as jose from 'jose';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { BelcotaxClientKeys } from '../../../services/belcotax/connection/BelcotaxClientKeys.js';
import { BelcotaxJwksEndpoint } from './BelcotaxJwksEndpoint.js';

describe('Endpoint.BelcotaxJwks', () => {
    beforeEach(() => {
        BelcotaxClientKeys.reset();
        TestUtils.scheduleAfterThisTest(() => {
            BelcotaxClientKeys.reset();
        });
    });

    async function getJwks(url = '/belcotax/jwks') {
        const response = await testServer.test(
            new BelcotaxJwksEndpoint(),
            new Request({ method: 'GET', url, host: STAMHOOFD.domains.api }),
        );
        expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
        return JSON.parse(response.body as string) as { keys: jose.JWK[] };
    }

    test('only publishes the public members of the key', async () => {
        const { privateKey } = await jose.generateKeyPair('RS256', { extractable: true });
        const privateJwk = await jose.exportJWK(privateKey);
        TestUtils.setEnvironment('BELCOTAX_PRIVATE_KEY', {
            ...privateJwk,
            kid: 'staging-1',
            // Members a key from a vault can carry, which must never be published
            k: 'secret',
            key_ops: ['sign'],
            x5c: ['certificate'],
            ext: true,
        });

        const jwks = await getJwks();

        expect(jwks.keys).toEqual([
            {
                kty: 'RSA',
                n: privateJwk.n,
                e: privateJwk.e,
                kid: 'staging-1',
                alg: 'RS256',
                use: 'sig',
            },
        ]);
    });

    test('also publishes the public keys of the other environments, once per kid', async () => {
        const own = await jose.exportJWK(
            (await jose.generateKeyPair('RS256', { extractable: true })).privateKey,
        );
        const staging = await jose.exportJWK(
            (await jose.generateKeyPair('RS256', { extractable: true })).privateKey,
        );
        const localhost = await jose.exportJWK(
            (await jose.generateKeyPair('RS256', { extractable: true })).publicKey,
        );
        TestUtils.setEnvironment('BELCOTAX_PRIVATE_KEY', { ...own, kid: 'production' });
        TestUtils.setEnvironment('BELCOTAX_PUBLIC_KEYS', [
            // The shared list also holds our own key: published once
            { kty: 'RSA', n: own.n, e: own.e, kid: 'production' },
            // A private key that ended up in the list is published without its private members
            { ...staging, kid: 'staging', key_ops: ['sign'] },
            localhost,
            { kty: 'RSA', n: staging.n, e: staging.e, kid: 'staging' },
        ]);

        const jwks = await getJwks();

        expect(jwks.keys).toEqual([
            { kty: 'RSA', n: own.n, e: own.e, kid: 'production', alg: 'RS256', use: 'sig' },
            { kty: 'RSA', n: staging.n, e: staging.e, kid: 'staging', alg: 'RS256', use: 'sig' },
            {
                kty: 'RSA',
                n: localhost.n,
                e: localhost.e,
                kid: await jose.calculateJwkThumbprint(localhost),
                alg: 'RS256',
                use: 'sig',
            },
        ]);
    });

    test('refuses public keys that are no RSA keys', async () => {
        TestUtils.setEnvironment('BELCOTAX_PUBLIC_KEYS', [
            { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
        ]);

        await expect(BelcotaxClientKeys.getJwks()).rejects.toThrow(
            'BELCOTAX_PUBLIC_KEYS has to be a list of RSA keys in JWK format',
        );
    });

    test('also answers with a trailing slash', async () => {
        const jwks = await getJwks('/belcotax/jwks/');

        expect(jwks.keys).toHaveLength(1);
    });

    test('refuses a key without its private part', async () => {
        const { publicKey } = await jose.generateKeyPair('RS256', { extractable: true });
        TestUtils.setEnvironment('BELCOTAX_PRIVATE_KEY', await jose.exportJWK(publicKey));

        await expect(BelcotaxClientKeys.get()).rejects.toThrow(
            'BELCOTAX_PRIVATE_KEY has to be a private RSA key in JWK format',
        );
    });

    test('names a key without kid by its thumbprint', async () => {
        const jwks = await getJwks();

        expect(jwks.keys).toHaveLength(1);
        expect(Object.keys(jwks.keys[0]).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n', 'use']);
        expect(jwks.keys[0].kid).toBe(await jose.calculateJwkThumbprint(jwks.keys[0]));
    });
});
