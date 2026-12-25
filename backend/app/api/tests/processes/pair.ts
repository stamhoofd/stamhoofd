import { fork } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { stringify } from 'node:querystring';
import { buffer } from 'node:stream/consumers';
import type { Request } from '@stamhoofd/node-endpoints';
import { Version } from '@stamhoofd/structures';
import nock from 'nock';
import { onTestFinished } from 'vitest';

type Side = 'a' | 'b';
export type Command =
    | { type: 'start'; environment: typeof STAMHOOFD; scenario?: string; side: Side }
    | { type: 'release'; id: number };

export type Scenario = {
    side: Side;
    pause: (name: string, data?: unknown) => Promise<void>;
};

type Hit = { name: string; id: number; data: unknown };

class ApiProcess {
    private child = fork(new URL('./child.ts', import.meta.url), {
        execArgv: [
            '--experimental-test-module-mocks',
            '--experimental-loader',
            new URL('../../../../../tests/api-source-loader.mjs', import.meta.url).href,
        ],
        silent: true,
    });
    private closed = once(this.child, 'close');
    private messages: Hit[] = [];
    private events = new EventTarget();
    private output = '';
    private port = 0;

    constructor(
        readonly side: Side,
        scenario?: URL,
    ) {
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

    get pid() {
        return this.child.pid;
    }

    async ready() {
        this.port = Number((await this.waitFor('ready')).data);
    }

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

    async kill() {
        this.child.kill('SIGKILL');
        await this.closed;
    }

    async terminate() {
        this.child.kill('SIGTERM');
        return this.closed;
    }
}

/** Start after creating fixtures. Each child sees the current test environment and shared database. */
export async function startPair(scenario?: URL) {
    nock.enableNetConnect(/^127\.0\.0\.1:/);
    const pair = {
        a: new ApiProcess('a', scenario),
        b: new ApiProcess('b', scenario),
        async restart(side: Side) {
            await pair[side].kill();
            pair[side] = new ApiProcess(side, scenario);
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
