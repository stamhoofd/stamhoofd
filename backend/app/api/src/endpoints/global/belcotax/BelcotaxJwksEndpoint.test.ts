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

    async function getJwks() {
        const response = await testServer.test(
            new BelcotaxJwksEndpoint(),
            new Request({ method: 'GET', url: '/belcotax/jwks', host: STAMHOOFD.domains.api }),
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

    test('names a key without kid by its thumbprint', async () => {
        const jwks = await getJwks();

        expect(jwks.keys).toHaveLength(1);
        expect(Object.keys(jwks.keys[0]).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n', 'use']);
        expect(jwks.keys[0].kid).toBe(await jose.calculateJwkThumbprint(jwks.keys[0]));
    });
});
