import { TestUtils } from '@stamhoofd/test-utils';
import { FrontendServerAddresses } from './FrontendServerAddresses.js';

describe('FrontendServerAddresses', () => {
    const servers = FrontendServerAddresses.shared;

    test('matches single addresses, ranges and bracketed IPv6 addresses', () => {
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', ['203.0.113.10', '10.0.0.0/24', '2001:db8:1::/48']);

        expect(servers.configured).toBe(true);
        expect(servers.includes('203.0.113.10')).toBe(true);
        expect(servers.includes('10.0.0.4')).toBe(true);
        expect(servers.includes('[2001:db8:1::5]')).toBe(true);
        expect(servers.includes('203.0.113.11')).toBe(false);
        expect(servers.includes('10.0.1.4')).toBe(false);
        expect(servers.includes('')).toBe(false);
    });

    test.each(['production', 'staging', 'test'] as const)('is not configured in %s without the setting', (environment) => {
        TestUtils.setEnvironment('environment', environment);
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', undefined);

        expect(servers.configured).toBe(false);
        expect(servers.includes('127.0.0.1')).toBe(false);
    });

    test('an empty list or only invalid entries are not a configuration', () => {
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', []);
        expect(servers.configured).toBe(false);
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', ['not-an-address']);
        expect(servers.configured).toBe(false);
    });

    test('development uses loopback as its own server', () => {
        TestUtils.setEnvironment('environment', 'development');
        TestUtils.setEnvironment('PRERENDER_ALLOWED_SERVER_IPS', undefined);

        expect(servers.configured).toBe(true);
        expect(servers.includes('127.0.0.1')).toBe(true);
        expect(servers.includes('[::1]')).toBe(true);
        expect(servers.includes('203.0.113.10')).toBe(false);
    });
});
