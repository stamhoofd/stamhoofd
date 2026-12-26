import { logs, SeverityNumber } from '@opentelemetry/api';
import type { Resolver as DnsResolver } from 'node:dns/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net, { type AddressInfo, isIPv4, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream';
import { type BlockReason, type ConnectionTarget, type DestinationPolicy, HostLimitError } from './DestinationPolicy.js';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

/**
 * A resource of an allowed host that fails leaves a hole in the document or page (a missing logo or font)
 * while the render itself succeeds. Log it, so a document with a missing image can be explained.
 */
function logResourceFailed(reason: 'unreachable' | 'no_response') {
    logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Render resource failed', attributes: { reason } });
}

/** Headers that belong to one connection and are never forwarded. */
const HOP_BY_HOP_HEADERS = new Set([
    'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

/**
 * Copy headers for forwarding: without hop-by-hop headers, without headers named in
 * `Connection`, and without anything Node refuses to send.
 */
function forwardableHeaders(rawHeaders: string[]): string[] {
    const named = new Set<string>();
    for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
        if (rawHeaders[i]!.toLowerCase() === 'connection') {
            for (const name of rawHeaders[i + 1]!.split(',')) {
                named.add(name.trim().toLowerCase());
            }
        }
    }
    // The length frames the body. It is never dropped because `Connection` happens to name it.
    named.delete('content-length');
    // A body with both headers is ambiguous. Node decoded it as chunked, so drop the length.
    const chunked = rawHeaders.some((name, i) => i % 2 === 0 && name.toLowerCase() === 'transfer-encoding');

    const headers: string[] = [];
    for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
        const name = rawHeaders[i]!;
        const value = rawHeaders[i + 1]!;
        const lower = name.toLowerCase();
        if (HOP_BY_HOP_HEADERS.has(lower) || named.has(lower) || (chunked && lower === 'content-length')) {
            continue;
        }
        try {
            http.validateHeaderName(name);
            http.validateHeaderValue(name, value);
        } catch {
            continue;
        }
        headers.push(name, value);
    }
    return headers;
}

function withoutHeader(headers: string[], name: string): string[] {
    return headers.filter((_, i) => headers[i - (i % 2)]!.toLowerCase() !== name);
}

/**
 * The forward proxy of one render. Its browser context sends every connection through it,
 * including those that request interception never sees: popups, shared and service workers
 * and WebSockets.
 *
 * The proxy only serves a host and port that the render's request filter approved, so those
 * unseen connections only get through to a host and port the page was already allowed to
 * use. It resolves the host
 * itself, checks every address against the destination policy and connects to an address it
 * checked. Chromium never resolves the name, so a DNS answer that changes later (rebinding)
 * cannot move a connection to another address.
 *
 * It listens on loopback on its own port and lives as long as its render. No handler may
 * throw and every socket has an error listener: an uncaught error here would stop the whole
 * renderer process.
 */
export class RenderProxy {
    /**
     * Distinct hostnames one render may look up. A document or page uses a handful of hosts
     * (files, fonts, API, analytics); this leaves ample room and bounds the DNS work a single
     * document can cause.
     */
    static readonly MAX_HOSTS = 50;

    /**
     * Per address. Chromium's own fallback between addresses does not apply behind a proxy,
     * so IPv4 addresses are tried first and an address that does not answer is given up soon.
     */
    static readonly CONNECT_TIMEOUT_MS: number = 3000;

    /**
     * How long an origin may stay silent after a connection is made: on a plain http request,
     * or in a tunnel before its first byte. Renders give up after 30 seconds, so this ends
     * well before that and only the resource of the silent origin fails.
     */
    static readonly RESPONSE_TIMEOUT_MS: number = 10_000;

    /** Tunnels are for https and WebSockets. Other ports are not opened, except in development. */
    static readonly TUNNEL_PORTS = new Set([443, 80]);

    private readonly server = http.createServer();
    private readonly sockets = new Set<Duplex>();
    private readonly lookups = new Map<string, Promise<string[]>>();
    private readonly approved = new Set<string>();
    private readonly connections = new Map<string, Set<string>>();
    private readonly resolver: DnsResolver;
    private refused: string | null = null;

    private constructor(private readonly policy: DestinationPolicy) {
        this.resolver = policy.createResolver();
        this.server.on('error', () => {});
        this.server.on('clientError', (_error, socket) => socket.destroy());
        this.server.on('connection', (socket) => {
            this.track(socket);
            // Bound to loopback already; refuse anything else in case that ever changes.
            if (socket.remoteAddress !== '127.0.0.1' || this.refused !== null) {
                socket.destroy();
            }
        });
        this.server.on('connect', (request: IncomingMessage, client: Duplex, head: Buffer) => {
            this.handleConnect(request, client, head).catch(() => client.destroy());
        });
        this.server.on('request', (request, response) => {
            this.handleRequest(request, response).catch(() => response.destroy());
        });
        this.server.on('upgrade', (_request, socket) => socket.destroy());
    }

    static async listen(policy: DestinationPolicy): Promise<RenderProxy> {
        const proxy = new RenderProxy(policy);
        await new Promise<void>((resolve, reject) => {
            proxy.server.once('error', reject);
            proxy.server.listen(0, '127.0.0.1', () => {
                proxy.server.off('error', reject);
                resolve();
            });
        });
        return proxy;
    }

    /** The value for the browser context's `proxyServer` option. */
    get url(): string {
        return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    }

    /** One lookup per hostname per render, shared by the proxy and request interception. */
    resolve(hostname: string): Promise<string[]> {
        let addresses = this.lookups.get(hostname);
        if (!addresses) {
            if (this.lookups.size >= RenderProxy.MAX_HOSTS) {
                return Promise.reject(new HostLimitError('Too many hosts in one render'));
            }
            addresses = this.policy.resolve(hostname, this.resolver);
            addresses.catch(() => {});
            this.lookups.set(hostname, addresses);
        }
        return addresses;
    }

    /**
     * The request filter's check, using this render's lookups. A URL that passes is approved:
     * from then on the proxy serves its host and port. Everything the filter never saw
     * (popups, workers, Chromium's own requests) stays refused.
     */
    async checkUrl(rawUrl: string): Promise<BlockReason | null> {
        const reason = await this.policy.checkUrl(rawUrl, hostname => this.resolve(hostname));
        if (reason === null) {
            const url = new URL(rawUrl);
            this.approved.add(RenderProxy.key(url.hostname, url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port)));
        }
        return reason;
    }

    /** Every address this render connected to for a host and port. Empty when it never connected. */
    connectedAddresses(hostname: string, port: number): string[] {
        return [...this.connections.get(RenderProxy.key(hostname, port)) ?? []];
    }

    /** Stop serving this render: drop open connections and refuse new ones. */
    refuseAll(reason: string): void {
        this.refused ??= reason;
        for (const socket of this.sockets) {
            socket.destroy();
        }
    }

    /** Refuse everything, cancel running lookups and stop listening. */
    async close(): Promise<void> {
        this.refuseAll('closed');
        try {
            this.resolver.cancel();
        } catch {
            // Nothing to cancel.
        }
        await new Promise<void>((resolve) => {
            this.server.close(() => resolve());
            this.server.closeAllConnections();
        });
    }

    private static key(hostname: string, port: number): string {
        return `${hostname.toLowerCase().replace(/\.+$/, '').replace(/^\[(.*)\]$/, '$1')}:${port}`;
    }

    /** Remember a socket for cleanup and give it an error listener for its whole life. */
    private track(socket: Duplex): void {
        socket.on('error', () => socket.destroy());
        this.sockets.add(socket);
        socket.once('close', () => this.sockets.delete(socket));
    }

    /** Open a connection to an address that passed the policy. No name is resolved here. */
    protected openSocket(address: string, port: number): Socket {
        return net.connect({ host: address, port });
    }

    /** Whether a tunnel to this port may be opened. */
    protected isTunnelPort(port: number): boolean {
        return RenderProxy.TUNNEL_PORTS.has(port) || STAMHOOFD.environment === 'development';
    }

    /**
     * Check the host, then connect to the first of its checked addresses that answers.
     * `abandoned` tells that the client is gone, so the connection is not needed any more.
     */
    private async connect(hostname: string, target: ConnectionTarget, abandoned: () => boolean): Promise<Socket | BlockReason | 'unapproved' | 'unreachable'> {
        const key = RenderProxy.key(hostname, target.port);
        if (!this.approved.has(key)) {
            return 'unapproved';
        }
        const vetted = await this.policy.vetHost(hostname, target, host => this.resolve(host));
        if ('reason' in vetted) {
            return vetted.reason;
        }

        const addresses = [...vetted.addresses.filter(address => isIPv4(address)), ...vetted.addresses.filter(address => !isIPv4(address))];
        for (const address of addresses) {
            if (this.refused !== null || abandoned()) {
                break;
            }
            const socket = this.openSocket(address, target.port);
            this.track(socket);
            const connected = await new Promise<boolean>((resolve) => {
                socket.setTimeout(RenderProxy.CONNECT_TIMEOUT_MS, () => resolve(false));
                socket.once('connect', () => resolve(true));
                socket.once('error', () => resolve(false));
                socket.once('close', () => resolve(false));
            });
            if (connected && this.refused === null && !abandoned()) {
                socket.setTimeout(0);
                this.connections.set(key, (this.connections.get(key) ?? new Set()).add(address));
                return socket;
            }
            socket.destroy();
        }
        if (this.refused === null && !abandoned()) {
            logResourceFailed('unreachable');
        }
        return 'unreachable';
    }

    /** `CONNECT host:port`: a tunnel for https and WebSockets. */
    private async handleConnect(request: IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
        const reply = (status: string) => {
            if (!client.destroyed) {
                client.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
            }
        };
        if (this.refused !== null) {
            client.destroy();
            return;
        }

        let url: URL;
        try {
            // The URL parser drops the default port and normalizes numeric hosts.
            url = new URL(`https://${request.url ?? ''}`);
        } catch {
            reply('400 Bad Request');
            return;
        }
        const port = url.port === '' ? 443 : Number(url.port);
        if (!this.isTunnelPort(port)) {
            reply('403 Forbidden');
            return;
        }

        // Notice a client that leaves while the tunnel is being opened. It has nothing to send yet.
        const leftEarly = () => client.destroy();
        client.once('end', leftEarly);
        client.resume();

        // The proxy cannot see what goes through a tunnel. A tunnel to port 443 is treated as
        // https, which is what our own servers are exempt for.
        const upstream = await this.connect(url.hostname, { secure: port === 443, port }, () => client.destroyed);
        if (typeof upstream === 'string') {
            reply(upstream === 'unreachable' ? '502 Bad Gateway' : '403 Forbidden');
            return;
        }
        if (client.destroyed) {
            upstream.destroy();
            return;
        }

        // From here an ended side is a normal half-close: what was read must still be delivered.
        client.off('end', leftEarly);
        // When one side closes after ending normally, the other may still have bytes to write
        // that were already read. Let it finish before closing; after an error, drop it.
        client.once('close', () => client.readableEnded ? upstream.end(() => upstream.destroy()) : upstream.destroy());
        upstream.once('close', () => upstream.readableEnded ? client.end(() => client.destroy()) : client.destroy());

        // An origin that accepts the connection and then stays silent would keep a request
        // waiting until the render times out. Give up on a tunnel that never carried a byte back.
        upstream.setTimeout(RenderProxy.RESPONSE_TIMEOUT_MS, () => {
            upstream.destroy();
            logResourceFailed('no_response');
        });
        upstream.once('data', () => upstream.setTimeout(0));

        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
    }

    /** `GET http://host/path`: a plain http request, forwarded over a checked connection. */
    private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
        request.on('error', () => {});
        response.on('error', () => {});
        // Answer with a status when nothing was sent yet; otherwise cut the response short,
        // which fails that one resource in the page.
        const fail = (status: number) => {
            try {
                if (response.headersSent || response.destroyed) {
                    response.destroy();
                } else {
                    response.writeHead(status, { 'Content-Length': '0', 'Connection': 'close' });
                    response.end();
                }
            } catch {
                response.destroy();
            }
        };
        if (this.refused !== null) {
            response.destroy();
            return;
        }

        let url: URL;
        try {
            url = new URL(request.url ?? '');
        } catch {
            fail(400);
            return;
        }
        if (url.protocol !== 'http:' || request.headers.upgrade !== undefined) {
            fail(400);
            return;
        }
        // A body on GET or HEAD has no defined meaning and origins disagree on where it ends.
        const hasBody = request.headers['transfer-encoding'] !== undefined || Number(request.headers['content-length'] ?? 0) > 0;
        if ((request.method === 'GET' || request.method === 'HEAD') && hasBody) {
            fail(400);
            return;
        }

        const socket = await this.connect(url.hostname, { secure: false, port: url.port === '' ? 80 : Number(url.port) }, () => response.destroyed);
        if (typeof socket === 'string') {
            fail(socket === 'unreachable' ? 502 : 403);
            return;
        }
        if (response.destroyed) {
            socket.destroy();
            return;
        }

        // The request must use the checked connection, not one the agent would open by name.
        const agent = new http.Agent();
        agent.createConnection = () => socket;
        const forward = http.request({
            agent,
            method: request.method,
            path: url.pathname + url.search,
            // The Host is the one that was checked, not what the client put in its header.
            headers: [...withoutHeader(forwardableHeaders(request.rawHeaders), 'host'), 'Host', url.host, 'Connection', 'close'],
            setHost: false,
        });
        forward.on('error', () => fail(502));
        // Closed without any response, for example a connection that ends before a header.
        forward.on('close', () => {
            if (!response.headersSent) {
                fail(502);
            }
        });
        forward.setTimeout(RenderProxy.RESPONSE_TIMEOUT_MS, () => {
            forward.destroy();
            fail(504);
            logResourceFailed('no_response');
        });
        // An origin that switches protocols is not something a document or page needs.
        forward.on('upgrade', (_upstream, upgraded) => {
            upgraded.on('error', () => {});
            upgraded.destroy();
            fail(502);
        });
        forward.on('response', (upstream) => {
            try {
                upstream.on('error', () => {});
                const status = upstream.statusCode ?? 0;
                if (!Number.isInteger(status) || status < 200 || status > 599) {
                    throw new Error('Invalid status code');
                }
                // The reason phrase is not forwarded: Node writes its own for the status.
                response.writeHead(status, forwardableHeaders(upstream.rawHeaders));
                // Ends the response with the origin, and destroys it when the origin breaks off.
                pipeline(upstream, response, () => {});
            } catch {
                upstream.destroy();
                socket.destroy();
                fail(502);
            }
        });
        response.once('close', () => {
            forward.destroy();
            socket.destroy();
        });
        pipeline(request, forward, (error) => {
            if (error) {
                forward.destroy();
            }
        });
    }
}
