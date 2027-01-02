import { STExpect, TestUtils } from '@stamhoofd/test-utils';
import { BelcotaxConfig } from './BelcotaxConfig.js';

describe('BelcotaxConfig', () => {
    const localIssuer = 'https://sso.belcotax.test/dex/realms/belcotax';

    beforeEach(() => {
        TestUtils.setEnvironment('BELCOTAX_ISSUER', undefined);
        TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', undefined);
        TestUtils.setEnvironment('BELCOTAX_API_URL', undefined);
        TestUtils.setEnvironment('environment', 'development');
    });

    test('the issuer of the local realm selects the local environment', () => {
        TestUtils.setEnvironment('BELCOTAX_ISSUER', localIssuer);
        expect(BelcotaxConfig.environment).toBe('local');
        expect(BelcotaxConfig.isConfigured).toBe(true);
    });

    test('the issuer of the local realm takes precedence over a client ID', () => {
        TestUtils.setEnvironment('BELCOTAX_ISSUER', localIssuer);
        TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', 'stamhoofd-test');
        expect(BelcotaxConfig.environment).toBe('local');
    });

    test('the local realm is disabled in production', () => {
        TestUtils.setEnvironment('environment', 'production');
        TestUtils.setEnvironment('BELCOTAX_ISSUER', localIssuer);
        TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', 'stamhoofd');
        expect(BelcotaxConfig.environment).toBeNull();
        expect(BelcotaxConfig.isConfigured).toBe(false);
    });

    test('a client ID connects a production server to production', async () => {
        TestUtils.setEnvironment('environment', 'production');
        TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', 'stamhoofd');
        expect(BelcotaxConfig.environment).toBe('production');
        expect(BelcotaxConfig.isConfigured).toBe(true);
        expect((await BelcotaxConfig.getIssuer()).metadata.issuer).toBe(
            'https://fediamapi.minfin.fgov.be/sso/oauth2',
        );
        expect(BelcotaxConfig.apiUrl).toBe('https://wsapi.minfin.fgov.be/Belcotax/Bulk/OAU/v1');
    });

    test.each(['development', 'staging', 'test'] as const)(
        'a client ID connects a %s server to acceptance',
        async (environment) => {
            TestUtils.setEnvironment('environment', environment);
            TestUtils.setEnvironment('BELCOTAX_CLIENT_ID', 'stamhoofd-test');
            expect(BelcotaxConfig.environment).toBe('acceptance');
            expect(BelcotaxConfig.isConfigured).toBe(true);
            expect((await BelcotaxConfig.getIssuer()).metadata.issuer).toBe(
                'https://fediamapi-a.minfin.be/sso/oauth2',
            );
            expect(BelcotaxConfig.apiUrl).toBe('https://wsapi-a.minfin.be/Belcotax/Bulk/OAU/v1');
        },
    );

    test('is disabled without an issuer or client ID', async () => {
        expect(BelcotaxConfig.environment).toBeNull();
        expect(BelcotaxConfig.isConfigured).toBe(false);
        await expect(BelcotaxConfig.getIssuer()).rejects.toThrow(
            STExpect.simpleError({ code: 'belcotax_not_configured' }),
        );
    });
});
