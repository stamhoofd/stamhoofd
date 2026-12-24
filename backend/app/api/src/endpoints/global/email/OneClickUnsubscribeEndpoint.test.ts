import { EmailAddress } from '@stamhoofd/email';
import { VersionMiddleware } from '@stamhoofd/backend-middleware';
import { Request } from '@stamhoofd/node-endpoints';
import { Version } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { testServer } from '../../../../tests/helpers/TestServer.js';
import { OneClickUnsubscribeEndpoint } from './OneClickUnsubscribeEndpoint.js';

describe('Endpoint.OneClickUnsubscribe', () => {
    const endpoint = new OneClickUnsubscribeEndpoint();

    async function createAddress() {
        return await EmailAddress.getOrCreate(
            'one-click-' + Math.random().toString(36).substring(2) + '@example.com',
            null,
        );
    }

    function post(query: Record<string, string>) {
        return Request.post({
            path: '/email/unsubscribe',
            host: STAMHOOFD.domains.api,
            query,
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: 'List-Unsubscribe=One-Click',
        });
    }

    test('A one-click POST unsubscribes the address from all emails', async () => {
        const address = await createAddress();

        await testServer.test(
            endpoint,
            post({ id: address.id, token: address.token!, type: 'all' }),
        );

        const updated = await EmailAddress.getByID(address.id);
        expect(updated?.unsubscribedAll).toBe(true);
        expect(updated?.unsubscribedMarketing).toBe(false);
    });

    test('A one-click POST for marketing only unsubscribes from marketing emails', async () => {
        const address = await createAddress();

        await testServer.test(
            endpoint,
            post({ id: address.id, token: address.token!, type: 'marketing' }),
        );

        const updated = await EmailAddress.getByID(address.id);
        expect(updated?.unsubscribedAll).toBe(false);
        expect(updated?.unsubscribedMarketing).toBe(true);
    });

    test('A wrong token is rejected', async () => {
        const address = await createAddress();

        await expect(
            testServer.test(
                endpoint,
                post({ id: address.id, token: 'wrong-token-value', type: 'all' }),
            ),
        ).rejects.toThrow('Invalid token or id');

        const updated = await EmailAddress.getByID(address.id);
        expect(updated?.unsubscribedAll).toBe(false);
    });

    test('A GET redirects to the unsubscribe page without unsubscribing', async () => {
        const address = await createAddress();

        const response = await testServer.test(
            endpoint,
            Request.get({
                path: '/email/unsubscribe',
                host: STAMHOOFD.domains.api,
                query: {
                    id: address.id,
                    token: address.token!,
                    type: 'marketing',
                    locale: 'nl-BE',
                },
            }),
        );

        expect(response.status).toBe(302);
        const location = new URL(response.headers['location'] as string);
        expect(location.host).toBe(STAMHOOFD.domains.dashboard);
        expect(location.pathname).toBe('/nl-BE/unsubscribe');
        expect(location.searchParams.get('id')).toBe(address.id);
        expect(location.searchParams.get('token')).toBe(address.token);
        expect(location.searchParams.get('type')).toBe('marketing');

        const updated = await EmailAddress.getByID(address.id);
        expect(updated?.unsubscribedAll).toBe(false);
        expect(updated?.unsubscribedMarketing).toBe(false);
    });

    test('A GET never redirects to another host via the locale', async () => {
        const response = await testServer.test(
            endpoint,
            Request.get({
                path: '/email/unsubscribe',
                host: STAMHOOFD.domains.api,
                query: { id: 'x', token: 'y', locale: 'evil.com/' },
            }),
        );

        const location = new URL(response.headers['location'] as string);
        expect(location.host).toBe(STAMHOOFD.domains.dashboard);
        expect(location.pathname).toBe('/unsubscribe');
    });

    test('An unknown id or a short token is rejected', async () => {
        const address = await createAddress();

        await expect(
            testServer.test(
                endpoint,
                post({ id: 'unknown-id-value', token: address.token!, type: 'all' }),
            ),
        ).rejects.toThrow('Invalid token or id');

        await expect(
            testServer.test(endpoint, post({ id: address.id, token: '', type: 'all' })),
        ).rejects.toThrow('Invalid token or id');
    });

    test('An unknown type is rejected instead of unsubscribing from everything', async () => {
        const address = await createAddress();

        await expect(
            testServer.test(
                endpoint,
                post({ id: address.id, token: address.token!, type: 'other' }),
            ),
        ).rejects.toThrow('Invalid type');

        const updated = await EmailAddress.getByID(address.id);
        expect(updated?.unsubscribedAll).toBe(false);
    });

    test('A one-click POST with a multipart body works', async () => {
        const address = await createAddress();
        const boundary = 'boundary123';

        await testServer.test(
            endpoint,
            Request.post({
                path: '/email/unsubscribe',
                host: STAMHOOFD.domains.api,
                query: { id: address.id, token: address.token!, type: 'all' },
                headers: { 'content-type': 'multipart/form-data; boundary=' + boundary },
                body:
                    '--' +
                    boundary +
                    '\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--' +
                    boundary +
                    '--\r\n',
            }),
        );

        const updated = await EmailAddress.getByID(address.id);
        expect(updated?.unsubscribedAll).toBe(true);
    });

    test('A GET without locale redirects to the unsubscribe page without locale', async () => {
        const response = await testServer.test(
            endpoint,
            Request.get({
                path: '/email/unsubscribe',
                host: STAMHOOFD.domains.api,
                query: { id: 'x', token: 'y', type: 'all' },
            }),
        );

        const location = new URL(response.headers['location'] as string);
        expect(location.pathname).toBe('/unsubscribe');
    });

    describe('VersionMiddleware', () => {
        // Mail clients send no version: the url has none and there is no X-Version header
        function requestWithoutVersion(url: string) {
            return new Request({ method: 'POST', url, host: STAMHOOFD.domains.api });
        }

        // The tests set a default version on every request, production doesn't
        function handle(request: Request) {
            const defaultVersion = Request.defaultVersion;
            Request.defaultVersion = undefined;
            try {
                new VersionMiddleware({
                    latestVersions: { android: Version, ios: Version, web: Version },
                    minimumVersion: 1,
                }).handleRequest(request);
            } finally {
                Request.defaultVersion = defaultVersion;
            }
        }

        test('[Regression] allows the unsubscribe url without a version in production', () => {
            TestUtils.setEnvironment('environment', 'production');

            const request = requestWithoutVersion('/email/unsubscribe');
            expect(() => handle(request)).not.toThrow();
            expect(request.version).toBe(Version);
        });

        test('still requires a version for other urls in production', () => {
            TestUtils.setEnvironment('environment', 'production');

            expect(() => handle(requestWithoutVersion('/email/manage'))).toThrow();
        });
    });
});
