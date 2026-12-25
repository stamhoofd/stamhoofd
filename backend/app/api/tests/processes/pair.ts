import { fork } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { isAbsolute, join } from 'node:path';
import { stringify } from 'node:querystring';
import { buffer } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import type { Request } from '@stamhoofd/node-endpoints';
import { Version } from '@stamhoofd/structures';
import nock from 'nock';
import { onTestFinished } from 'vitest';

/** Stable slot in a pair. Restarting a child preserves its side but replaces its process. */
type Side = 'a' | 'b';

/**
 * Parent-to-child IPC messages. The initial `start` supplies the test environment
 * and scenario. Each `release` resumes one pause by its child-local ID.
 */
export type Command =
    | { type: 'start'; environment: typeof STAMHOOFD; scenario?: string; side: Side }
    | { type: 'release'; id: number };

/** Context passed to a scenario's `setup` or `boot` hook inside each child process. */
export type Scenario = {
    /** Identifies the child running this hook so a scenario can treat each side differently. */
    side: Side;
    /**
     * Notify the parent and wait for it to release this specific call.
     * Await the promise to block the operation, or use `void` for a notification.
     * Only send JSON-serializable data without secrets.
     */
    pause: (name: string, data?: unknown) => Promise<void>;
};

/** A scenario notification queued until the parent calls `waitFor` with its name. */
type Hit = { name: string; id: number; data: unknown };

/** Use the selected checkout's child entry point and loader together during rollback tests. */
function launch(checkout?: string) {
    if (checkout && !isAbsolute(checkout)) {
        throw new Error('Expected an absolute path to a built test checkout');
    }
    const api = checkout
        ? pathToFileURL(join(checkout, 'backend/app/api/'))
        : new URL('../../', import.meta.url);
    return fork(new URL('tests/processes/child.ts', api.href), {
        cwd: api,
        execArgv: [
            '--experimental-test-module-mocks',
            '--experimental-loader',
            new URL('../../../tests/api-source-loader.mjs', api.href).href,
        ],
        silent: true,
    });
}

/**
 * Parent-side handle to one child created by {@link startPair}.
 * Use `request` for HTTP traffic and `waitFor` to coordinate with the scenario
 * over IPC. A worker has no HTTP listener, so only the process and IPC methods apply.
 */
class ApiProcess {
    private readonly child: ReturnType<typeof fork>;
    private readonly closed: Promise<unknown[]>;
    private messages: Hit[] = [];
    private events = new EventTarget();
    private output = '';
    private port = 0;

    /** Fork immediately. The pair waits for `ready` before exposing the new child. */
    constructor(
        /** The slot this process occupies in its pair. */
        readonly side: Side,
        scenario?: URL,
        checkout?: string,
    ) {
        this.child = launch(checkout);
        this.closed = once(this.child, 'close');
        const capture = (chunk: Buffer) => {
            this.output = (this.output + chunk.toString()).slice(-4000);
        };
        this.child.stdout!.on('data', capture);
        this.child.stderr!.on('data', capture);
        this.child.on('message', (hit: Hit) => {
            this.messages.push(hit);
            this.events.dispatchEvent(new Event('change'));
        });
        this.child.once('close', () => this.events.dispatchEvent(new Event('change')));
        this.child.send({
            type: 'start',
            side,
            scenario: scenario?.href,
            environment: STAMHOOFD,
        } satisfies Command);
    }

    /** OS process ID, useful for verifying that a restart replaced the child. */
    get pid() {
        return this.child.pid;
    }

    /**
     * Consume the one-time startup message and record the listener port.
     * Startup allows extra time for both forks to load and transform the API.
     */
    async ready() {
        this.port = Number((await this.waitFor('ready', 20_000)).data);
    }

    /**
     * Consume the oldest matching notification, including ones sent before this call.
     * If the scenario awaits `pause`, call `release()` on the result before awaiting
     * the blocked request. Each release targets one occurrence, even for repeated names.
     *
     * @param timeout - Maximum wait in milliseconds.
     */
    async waitFor(name: string, timeout = 10_000) {
        const signal = AbortSignal.timeout(timeout);
        for (;;) {
            const index = this.messages.findIndex((hit) => hit.name === name);
            if (index !== -1) {
                const [hit] = this.messages.splice(index, 1);
                return {
                    data: hit.data,
                    release: () =>
                        this.child.send({ type: 'release', id: hit.id } satisfies Command),
                };
            }
            if (!this.child.connected || signal.aborted) {
                const reason = signal.aborted ? 'timeout' : 'exited';
                throw new Error(
                    `API ${this.side} (${this.pid}) ${reason} waiting for ${name}\n${this.output}`,
                );
            }
            await once(this.events, 'change', { signal }).catch(() => {});
        }
    }

    /**
     * Send a loopback request with the original host for tenant routing.
     * HTTP errors resolve with their status and headers. Non-empty JSON responses
     * are parsed; other bodies are returned as buffers, including binary downloads.
     */
    async request(request: Request, token?: { accessToken: string }) {
        const body = await request.bodyPromise;
        const query = stringify(request.query);
        return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: unknown }>(
            (resolve, reject) => {
                const req = http.request(
                    {
                        hostname: '127.0.0.1',
                        port: this.port,
                        method: request.method,
                        path: request.url + (query ? '?' + query : ''),
                        signal: AbortSignal.timeout(10_000),
                        headers: {
                            host: request.host,
                            'content-type': 'application/json',
                            'x-version': request.version ?? Version,
                            ...request.headers,
                            ...(token && { authorization: 'Bearer ' + token.accessToken }),
                        },
                    },
                    (res) => {
                        void buffer(res)
                            .then((bytes) => {
                                const type = res.headers['content-type']?.split(';')[0];
                                resolve({
                                    status: res.statusCode!,
                                    headers: res.headers,
                                    body:
                                        type === 'application/json' && bytes.length
                                            ? JSON.parse(bytes.toString())
                                            : bytes,
                                });
                            })
                            .catch(reject);
                    },
                );
                req.on('error', reject);
                req.end(body);
            },
        );
    }

    /** Simulate a crash with SIGKILL and wait for closure without running shutdown hooks. */
    async kill() {
        this.child.kill('SIGKILL');
        await this.closed;
    }

    /**
     * Send SIGTERM and resolve with the exit code and signal when the child closes.
     * Keep the promise pending while releasing any pauses on the shutdown path.
     */
    async terminate() {
        this.child.kill('SIGTERM');
        return this.closed;
    }
}

/**
 * Start two independent Node processes against the test database after creating fixtures.
 * Each child has its own memory and connection pool. Vitest stops both when the test ends.
 *
 * @param scenario - Local module under `tests/processes`. Its `setup` hook runs after
 * router creation and before listening. A `boot` hook takes over startup entirely.
 */
export async function startPair(scenario?: URL) {
    nock.enableNetConnect(/^127\.0\.0\.1:/);
    const pair = {
        a: new ApiProcess('a', scenario),
        b: new ApiProcess('b', scenario),
        /**
         * Replace one child while its peer stays live. Read `pair[side]` again after
         * restart because previously captured references still point to the old child.
         *
         * @param checkout - Absolute path to a built checkout for rollback tests.
         * Omit to use the current checkout. Cross-checkout runs require a scenario-free pair.
         */
        async restart(side: Side, checkout?: string) {
            if (checkout && scenario) {
                throw new Error('A scenario belongs to its own checkout');
            }
            await pair[side].kill();
            pair[side] = new ApiProcess(side, scenario, checkout);
            await pair[side].ready();
        },
    };
    onTestFinished(async () => {
        nock.disableNetConnect();
        await Promise.all([pair.a.kill(), pair.b.kill()]);
    });
    await Promise.all([pair.a.ready(), pair.b.ready()]);
    return pair;
}
