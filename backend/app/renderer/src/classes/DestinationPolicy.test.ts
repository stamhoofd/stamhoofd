import { TestUtils } from '@stamhoofd/test-utils';
import type { Resolver } from 'node:dns/promises';
import { DestinationPolicy } from './DestinationPolicy.js';

describe('DestinationPolicy', () => {
    const policy = new DestinationPolicy();

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test.each([
        '127.0.0.1', '127.255.255.254', // loopback
        '10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', // private
        '169.254.169.254', '169.254.42.42', // link-local, cloud metadata
        '100.64.0.1', '100.127.255.255', // carrier-grade NAT
        '0.0.0.0', '0.1.2.3', // unspecified
        '224.0.0.1', '239.255.255.255', // multicast
        '240.0.0.1', '255.255.255.255', // reserved, broadcast
        '192.0.2.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', // documentation, benchmarking
        '::', '::1', // unspecified, loopback
        'fe80::1', 'febf::1', // link-local
        'fc00::1', 'fd12:3456:789a::1', // unique local
        'fec0::1', // site-local
        'ff02::1', // multicast
        '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:a9fe:a9fe', // IPv4-mapped
        '::127.0.0.1', // IPv4-compatible
        '64:ff9b::7f00:1', '64:ff9b::10.0.0.1', // NAT64 of an internal address
        '2002:7f00:1::1', // 6to4
        '2001::1', // Teredo
        '2001:db8::1', // documentation
        '[::1]', '[fd00::1]', // bracketed, as Chromium reports remote addresses
        'fe80::1%eth0', 'not-an-ip', '', '1.2.3', '999.1.1.1',
    ])('blocks %s', (ip) => {
        expect(policy.isBlockedAddress(ip)).toBe(true);
    });

    test.each([
        '1.1.1.1', '8.8.8.8', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1', '169.253.255.255', '223.255.255.255',
        '2606:4700:4700::1111', '2a02:578::1', '::ffff:8.8.8.8', '::ffff:808:808', '64:ff9b::808:808', '[2a01:4f8:1c17:b17d::1]',
    ])('allows %s', (ip) => {
        expect(policy.isBlockedAddress(ip)).toBe(false);
    });

    test.each([
        ['http://127.0.0.1/', 'internal_address'],
        ['http://2130706433/', 'internal_address'],
        ['http://0x7f.1/', 'internal_address'],
        ['http://0177.0.0.1/', 'internal_address'],
        ['http://127.1/', 'internal_address'],
        ['http://0/', 'internal_address'],
        ['http://169.254.169.254/latest/meta-data', 'internal_address'],
        ['http://[::1]:8080/', 'internal_address'],
        ['http://[::ffff:127.0.0.1]/', 'internal_address'],
        ['http://[fd00::1]/', 'internal_address'],
        ['https://user:pass@10.0.0.1/', 'internal_address'],
        ['http://localhost/', 'internal_name'],
        ['http://LOCALHOST./', 'internal_name'],
        ['http://api.localhost/', 'internal_name'],
        ['http://printer.local/', 'internal_name'],
        ['http://metadata.google.internal/', 'internal_name'],
        ['http://mysql/', 'internal_name'],
        ['file:///etc/passwd', 'scheme'],
        ['ftp://example.com/', 'scheme'],
        ['chrome://settings', 'scheme'],
        ['javascript:alert(1)', 'scheme'],
        ['not a url', 'invalid_url'],
    ])('refuses %s without a DNS lookup', async (url, reason) => {
        const resolve = vi.spyOn(policy, 'resolve');

        expect(await policy.checkUrl(url)).toBe(reason);
        expect(resolve).not.toHaveBeenCalled();
    });

    test('allows a public address without a DNS lookup', async () => {
        const resolve = vi.spyOn(policy, 'resolve');

        expect(await policy.checkUrl('https://8.8.8.8/logo.png')).toBeNull();
        expect(resolve).not.toHaveBeenCalled();
    });

    test('allows a name that only resolves to public addresses', async () => {
        const resolve = vi.spyOn(policy, 'resolve').mockResolvedValue(['93.184.216.34', '2606:2800:220:1::1']);

        expect(await policy.checkUrl('https://Files.Example.com./logo.png')).toBeNull();
        expect(resolve).toHaveBeenCalledWith('files.example.com');
    });

    test.each([
        ['an internal IPv4 record', ['10.0.0.5']],
        ['one internal record among public ones', ['93.184.216.34', '127.0.0.1']],
        ['an internal IPv6 record', ['93.184.216.34', 'fd00::1']],
        ['a metadata record', ['169.254.169.254']],
        ['an IPv4-mapped loopback record', ['::ffff:127.0.0.1']],
    ])('refuses a name with %s', async (_name, records) => {
        vi.spyOn(policy, 'resolve').mockResolvedValue(records);

        expect(await policy.checkUrl('https://rebind.example.com/')).toBe('internal_address');
    });

    test('refuses a name that does not resolve', async () => {
        const resolve = vi.spyOn(policy, 'resolve').mockRejectedValueOnce(new Error('ENOTFOUND')).mockResolvedValueOnce([]);

        expect(await policy.checkUrl('https://missing.example.com/')).toBe('unresolvable');
        expect(await policy.checkUrl('https://missing.example.com/')).toBe('unresolvable');
        expect(resolve).toHaveBeenCalledTimes(2);
    });

    describe('resolve', () => {
        const resolver = (v4: string[] | Error, v6: string[] | Error) => ({
            resolve4: async () => {
                if (v4 instanceof Error) throw v4;
                return v4;
            },
            resolve6: async () => {
                if (v6 instanceof Error) throw v6;
                return v6;
            },
            cancel: () => {},
        }) as unknown as Resolver;

        test('returns the IPv4 and IPv6 addresses of a name', async () => {
            expect(await policy.resolve('example.com', resolver(['93.184.216.34'], ['2606:2800:220:1::1']))).toEqual(['93.184.216.34', '2606:2800:220:1::1']);
            expect(await policy.resolve('example.com', resolver(['93.184.216.34'], new Error('ENODATA')))).toEqual(['93.184.216.34']);
            expect(await policy.resolve('example.com', resolver(new Error('ENODATA'), ['2606:2800:220:1::1']))).toEqual(['2606:2800:220:1::1']);
        });

        test('fails when neither family has an address', async () => {
            await expect(policy.resolve('missing.example.com', resolver(new Error('ENOTFOUND'), new Error('ENOTFOUND')))).rejects.toThrow();
            await expect(policy.resolve('empty.example.com', resolver([], []))).rejects.toThrow();
        });

        test('an internal AAAA record refuses a name with a public A record', async () => {
            vi.spyOn(policy, 'createResolver').mockReturnValue(resolver(['93.184.216.34'], ['fd00::1']));

            expect(await policy.checkUrl('https://mixed.example.com/')).toBe('internal_address');
        });

        test('gives up after the lookup timeout when the name server does not answer', async () => {
            vi.spyOn(DestinationPolicy, 'LOOKUP_TIMEOUT_MS', 'get').mockReturnValue(100);
            const silent = { resolve4: async () => await new Promise(() => {}), resolve6: async () => await new Promise(() => {}), cancel: () => {} } as unknown as Resolver;

            await expect(policy.resolve('dead.example.com', silent)).rejects.toThrow('No address found');
        });

        test.each([
            ['AAAA', { resolve4: async () => ['93.184.216.34'], resolve6: async () => await new Promise<string[]>(() => {}) }, ['93.184.216.34']],
            ['A', { resolve4: async () => await new Promise<string[]>(() => {}), resolve6: async () => ['2606:2800:220:1::1'] }, ['2606:2800:220:1::1']],
        ])('uses the family that answered when the %s query stays unanswered', async (_family, queries, expected) => {
            vi.spyOn(DestinationPolicy, 'LOOKUP_TIMEOUT_MS', 'get').mockReturnValue(3000);
            vi.spyOn(DestinationPolicy, 'SECOND_FAMILY_GRACE_MS', 'get').mockReturnValue(100);
            const started = Date.now();

            expect(await policy.resolve('one-sided.example.com', { ...queries, cancel: () => {} } as unknown as Resolver)).toEqual(expected);
            // After the grace period, not after the full timeout.
            expect(Date.now() - started).toBeGreaterThanOrEqual(90);
            expect(Date.now() - started).toBeLessThan(1500);
        });

        test('waits for a slow family within the grace period, so its internal record still refuses the name', async () => {
            vi.spyOn(DestinationPolicy, 'SECOND_FAMILY_GRACE_MS', 'get').mockReturnValue(500);
            const slow = {
                resolve4: async () => ['93.184.216.34'],
                resolve6: async () => {
                    await new Promise(resolve => setTimeout(resolve, 100));
                    return ['fd00::1'];
                },
                cancel: () => {},
            } as unknown as Resolver;
            vi.spyOn(policy, 'createResolver').mockReturnValue(slow);

            expect(await policy.resolve('slow.example.com', slow)).toEqual(['93.184.216.34', 'fd00::1']);
            expect(await policy.checkUrl('https://slow.example.com/')).toBe('internal_address');
        });

        test('keeps waiting for the other family when the first one has no addresses', async () => {
            vi.spyOn(DestinationPolicy, 'SECOND_FAMILY_GRACE_MS', 'get').mockReturnValue(50);
            const late = {
                resolve4: async () => {
                    throw new Error('ENODATA');
                },
                resolve6: async () => {
                    await new Promise(resolve => setTimeout(resolve, 300));
                    return ['2606:2800:220:1::1'];
                },
                cancel: () => {},
            } as unknown as Resolver;

            expect(await policy.resolve('v6only.example.com', late)).toEqual(['2606:2800:220:1::1']);
        });

        test('an answer that arrives after the result does not change it', async () => {
            vi.spyOn(DestinationPolicy, 'SECOND_FAMILY_GRACE_MS', 'get').mockReturnValue(50);
            let answerLate!: (addresses: string[]) => void;
            const late = { resolve4: async () => ['93.184.216.34'], resolve6: async () => await new Promise<string[]>(resolve => answerLate = resolve), cancel: () => {} } as unknown as Resolver;

            const addresses = await policy.resolve('late.example.com', late);
            answerLate(['fd00::1']);
            await new Promise(resolve => setTimeout(resolve, 10));

            expect(addresses).toEqual(['93.184.216.34']);
        });

        test('names from the hosts file are only found in development', async () => {
            const noAnswer = resolver(new Error('ENOTFOUND'), new Error('ENOTFOUND'));

            await expect(policy.resolve('localhost', noAnswer)).rejects.toThrow();

            TestUtils.setEnvironment('environment', 'development');
            expect(await policy.resolve('localhost', noAnswer)).toEqual(expect.arrayContaining([expect.stringMatching(/^(127\.0\.0\.1|::1)$/)]));
        });
    });

    test('our own servers are only exempt for https on port 443', async () => {
        const trusting = new DestinationPolicy(address => address === '10.0.0.4');
        vi.spyOn(trusting, 'resolve').mockResolvedValue(['10.0.0.4']);

        expect(await trusting.checkUrl('https://10.0.0.4/')).toBeNull();
        expect(await trusting.checkUrl('https://shop.example.com/page')).toBeNull();
        expect(await trusting.checkUrl('https://shop.example.com:443/page')).toBeNull();
        for (const url of [
            'http://10.0.0.4/', 'http://10.0.0.4:443/', 'https://10.0.0.4:9091/', 'https://10.0.0.4:3306/', 'http://10.0.0.4:9090/metrics',
            'https://shop.example.com:8443/', 'http://shop.example.com/', 'https://10.0.0.5/',
        ]) {
            expect(await trusting.checkUrl(url)).toBe('internal_address');
        }
        expect(trusting.isBlockedAddress('10.0.0.4')).toBe(true);
        expect(trusting.isBlockedAddress('10.0.0.4', { secure: true, port: 443 })).toBe(false);
    });

    test('only development allows loopback, and nothing else', async () => {
        for (const environment of ['production', 'staging', 'test'] as const) {
            TestUtils.setEnvironment('environment', environment);
            expect(policy.isBlockedAddress('127.0.0.1')).toBe(true);
            expect(await policy.checkUrl('http://localhost/')).toBe('internal_name');
        }

        TestUtils.setEnvironment('environment', 'development');
        expect(policy.isBlockedAddress('127.0.0.1')).toBe(false);
        expect(policy.isBlockedAddress('::1')).toBe(false);
        expect(policy.isBlockedAddress('::ffff:127.0.0.1')).toBe(false);
        expect(policy.isBlockedAddress('10.0.0.1')).toBe(true);
        expect(policy.isBlockedAddress('169.254.169.254')).toBe(true);
    });
});
