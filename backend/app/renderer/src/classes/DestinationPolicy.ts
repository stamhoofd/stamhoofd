import { IPRange, IPRangeSet, ipToBigInt } from '@stamhoofd/utility/IPRange.js';
import { lookup, Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';

/** Why a destination was refused. Fixed values, safe for logs and metrics. */
export type BlockReason = 'scheme' | 'invalid_url' | 'internal_name' | 'internal_address' | 'unresolvable' | 'host_limit';

/** What a connection is for. Our own servers are only exempt for https on port 443. */
export type ConnectionTarget = { secure: boolean; port: number };

/** Looks up all addresses of a hostname. */
export type HostResolver = (hostname: string) => Promise<string[]>;

/** Thrown by a resolver when a render asks for more distinct hosts than allowed. */
export class HostLimitError extends Error {}

function rangeSet(ranges: string[]): IPRangeSet {
    const set = new IPRangeSet();
    for (const range of ranges) {
        set.addLine(range);
    }
    return set;
}

function toDottedIPv4(value: bigint): string {
    return [24n, 16n, 8n, 0n].map(shift => ((value >> shift) & 0xffn).toString()).join('.');
}

/** Rewrite a trailing dotted IPv4 part ("::ffff:1.2.3.4") to hex groups so every IPv6 form parses. */
function withoutDottedSuffix(ip: string): string {
    const match = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (!match) {
        return ip;
    }
    const bytes = match.slice(2).map(Number);
    if (bytes.some(byte => byte > 255)) {
        return ip;
    }
    return `${match[1]}${((bytes[0]! << 8) | bytes[1]!).toString(16)}:${((bytes[2]! << 8) | bytes[3]!).toString(16)}`;
}

/**
 * Decides which network destinations the renderer's Chromium may contact.
 * Only public unicast addresses are allowed: a host is refused when its name
 * is an internal one or when any address it resolves to is not public.
 */
export class DestinationPolicy {
    static shared = new DestinationPolicy();

    /**
     * One DNS query, and how often it is tried. The second try waits twice as long, so a name
     * server that never answers is given up after 4.5 seconds, within the overall timeout.
     */
    static readonly QUERY_TIMEOUT_MS = 1500;
    static readonly QUERY_TRIES = 2;

    /** Upper bound for looking up one hostname, whatever the resolver does. */
    static readonly LOOKUP_TIMEOUT_MS: number = 5000;

    /**
     * How long the second address family may take once the first has addresses. Both answers
     * normally arrive within milliseconds of each other; a second lets a retry of the slower
     * query still count, without making every request to such a host wait for the full timeout.
     */
    static readonly SECOND_FAMILY_GRACE_MS: number = 1000;

    private static readonly loopback = rangeSet(['127.0.0.0/8', '::1']);

    private static readonly blockedIPv4 = rangeSet([
        '0.0.0.0/8', // unspecified, "this network"
        '10.0.0.0/8', // private
        '100.64.0.0/10', // carrier-grade NAT
        '127.0.0.0/8', // loopback
        '169.254.0.0/16', // link-local, cloud metadata
        '172.16.0.0/12', // private
        '192.0.0.0/24', // IETF protocol assignments
        '192.0.2.0/24', // documentation
        '192.88.99.0/24', // 6to4 relay
        '192.168.0.0/16', // private
        '198.18.0.0/15', // benchmarking
        '198.51.100.0/24', // documentation
        '203.0.113.0/24', // documentation
        '224.0.0.0/4', // multicast
        '240.0.0.0/4', // reserved, broadcast
    ]);

    /** Global unicast space. Everything outside it (loopback, fc00::/7, fe80::/10, ff00::/8, ...) is refused. */
    private static readonly globalIPv6 = new IPRange('2000::/3');

    /** Parts of 2000::/3 that are not ordinary public hosts. */
    private static readonly blockedIPv6 = [
        '2001::/23', // IETF protocol assignments, Teredo
        '2001:db8::/32', // documentation
        '2002::/16', // 6to4, embeds an IPv4 address
        '3fff::/20', // documentation
    ].map(range => new IPRange(range));

    /** IPv6 ranges that carry an IPv4 address in their last 32 bits: IPv4-mapped and NAT64. */
    private static readonly embeddedIPv4 = [new IPRange('::ffff:0:0/96'), new IPRange('64:ff9b::/96')];

    private static readonly internalNames = ['localhost', 'local', 'internal', 'localdomain', 'home.arpa'];

    /**
     * @param isTrustedAddress addresses that are allowed even when they are not public,
     * such as our own web servers on a private network. They are only allowed for https
     * on port 443, never for other ports on the same machine. None by default.
     */
    constructor(private readonly isTrustedAddress: (address: string) => boolean = () => false) {}

    /** Development frontends and file hosts resolve to loopback, so loopback stays reachable there. */
    protected get allowLoopback(): boolean {
        return STAMHOOFD.environment === 'development';
    }

    /** Returns true for every address that is not a public unicast address, and for unparseable input. */
    isBlockedAddress(ip: string, target?: ConnectionTarget): boolean {
        // Chromium reports IPv6 remote addresses in brackets.
        const address = ip.trim().replace(/^\[(.*)\]$/, '$1');
        let parsed: ReturnType<typeof ipToBigInt>;
        try {
            parsed = ipToBigInt(withoutDottedSuffix(address));
        } catch {
            return true;
        }

        if (target?.secure === true && target.port === 443 && this.isTrustedAddress(address)) {
            return false;
        }
        if (this.allowLoopback && DestinationPolicy.loopback.includes(address)) {
            return false;
        }

        if (parsed.version === 4) {
            return DestinationPolicy.blockedIPv4.includes(toDottedIPv4(parsed.value));
        }

        for (const range of DestinationPolicy.embeddedIPv4) {
            if (range.includes(6, parsed.value)) {
                return this.isBlockedAddress(toDottedIPv4(parsed.value & 0xffffffffn), target);
            }
        }

        if (!DestinationPolicy.globalIPv6.includes(6, parsed.value)) {
            return true;
        }
        return DestinationPolicy.blockedIPv6.some(range => range.includes(6, parsed.value));
    }

    /** Names that never belong to a public host: localhost-style suffixes and single-label names. */
    isInternalName(hostname: string): boolean {
        if (this.allowLoopback) {
            return false;
        }
        if (!hostname.includes('.')) {
            return true;
        }
        return DestinationPolicy.internalNames.some(name => hostname === name || hostname.endsWith('.' + name));
    }

    /**
     * A DNS resolver for one render. It queries the configured name servers directly instead
     * of using Node's thread pool, so lookups run in parallel, stop after their own timeout
     * and can be cancelled when the render ends. One slow name cannot hold up other names
     * or other renders.
     */
    createResolver(): Resolver {
        return new Resolver({ timeout: DestinationPolicy.QUERY_TIMEOUT_MS, tries: DestinationPolicy.QUERY_TRIES });
    }

    /**
     * The IPv4 and IPv6 addresses of a hostname. Fails when neither family has an address.
     *
     * Each family is used as soon as it answers. Once one has addresses, the other gets a
     * short grace period and is then left out, and at the overall timeout whatever arrived is
     * used. A name server that ignores AAAA queries therefore does not make a host
     * unreachable. An address that was not seen here is never used: connections only go to
     * the returned addresses, and a render looks a name up once.
     *
     * Names that only exist in the hosts file or through mDNS are not found, which production
     * does not need. Development hostnames can be local only, so there the system resolver
     * is asked when DNS has no answer.
     */
    async resolve(hostname: string, resolver: Resolver = this.createResolver()): Promise<string[]> {
        const addresses: string[] = [];
        const timers: NodeJS.Timeout[] = [];
        await new Promise<void>((done) => {
            let pending = 2;
            const settled = (found: string[]) => {
                addresses.push(...found);
                pending--;
                if (pending === 0) {
                    done();
                } else if (addresses.length > 0) {
                    timers.push(setTimeout(done, DestinationPolicy.SECOND_FAMILY_GRACE_MS));
                }
            };
            timers.push(setTimeout(done, DestinationPolicy.LOOKUP_TIMEOUT_MS));
            for (const query of [resolver.resolve4(hostname), resolver.resolve6(hostname)]) {
                query.then(settled, () => settled([]));
            }
        });
        timers.forEach(timer => clearTimeout(timer));

        // Copy: a family that answers later must not change the result.
        if (addresses.length > 0) {
            return [...addresses];
        }
        if (this.allowLoopback) {
            return (await lookup(hostname, { all: true, verbatim: true })).map(record => record.address);
        }
        throw new Error('No address found');
    }

    /**
     * Decide whether a host may be contacted and on which addresses. The host is taken as the
     * URL parser normalizes it, which turns numeric forms such as "2130706433", "0x7f.1" or
     * "127.1" into a plain address before classification. Every address of a name must be
     * allowed. The returned addresses are the only ones a connection may use.
     */
    async vetHost(hostname: string, target?: ConnectionTarget, resolve: HostResolver = host => this.resolve(host)): Promise<{ addresses: string[] } | { reason: BlockReason }> {
        let host = hostname.toLowerCase().replace(/\.+$/, '');
        if (host.startsWith('[') && host.endsWith(']')) {
            host = host.slice(1, -1);
        }
        if (!host) {
            return { reason: 'invalid_url' };
        }

        if (isIP(host) !== 0) {
            return this.isBlockedAddress(host, target) ? { reason: 'internal_address' } : { addresses: [host] };
        }
        if (this.isInternalName(host)) {
            return { reason: 'internal_name' };
        }

        let addresses: string[];
        try {
            addresses = await resolve(host);
        } catch (error) {
            return { reason: error instanceof HostLimitError ? 'host_limit' : 'unresolvable' };
        }
        if (addresses.length === 0) {
            return { reason: 'unresolvable' };
        }
        if (addresses.some(address => this.isBlockedAddress(address, target))) {
            return { reason: 'internal_address' };
        }
        return { addresses };
    }

    /** Returns null when the host may be contacted, or the reason it may not. */
    async checkHost(hostname: string, target?: ConnectionTarget, resolve?: HostResolver): Promise<BlockReason | null> {
        const result = await this.vetHost(hostname, target, resolve);
        return 'reason' in result ? result.reason : null;
    }

    /** Returns null when Chromium may request this http(s) URL, or the reason it may not. */
    async checkUrl(rawUrl: string, resolve?: HostResolver): Promise<BlockReason | null> {
        let url: URL;
        try {
            url = new URL(rawUrl);
        } catch {
            return 'invalid_url';
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return 'scheme';
        }
        const secure = url.protocol === 'https:';
        return await this.checkHost(url.hostname, { secure, port: url.port === '' ? (secure ? 443 : 80) : Number(url.port) }, resolve);
    }
}
