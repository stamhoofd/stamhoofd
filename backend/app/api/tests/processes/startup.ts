import * as crons from '@stamhoofd/crons';
import { ApplicationLifecycle } from '@stamhoofd/node-application';
import { Database, Migration } from '@stamhoofd/node-database';
import { RouterServer } from '@stamhoofd/node-endpoints';
import { createServer, type Server } from 'node:http';
import { mock } from 'node:test';
import { UniqueMemberNumberService } from '../../src/services/UniqueMemberNumberService.js';
import { UniqueUserService } from '../../src/services/UniqueUserService.js';
import type { Scenario } from './pair.js';

/**
 * Exercise production startup while recording which tasks this child owns.
 * The scenario URL selects roles by side (e.g. `?a=api&b=worker`). Omitting a
 * side exercises combined startup. `fail=b` makes B's seed run fail once released.
 *
 * @returns The loopback port, or zero for a worker without an HTTP listener.
 */
export async function boot(scenario: Scenario) {
    const { side, pause } = scenario;
    const params = new URL(import.meta.url).searchParams;
    const role = params.get(side);
    if (role) process.env.STAMHOOFD_API_ROLE = role;
    else delete process.env.STAMHOOFD_API_ROLE;

    const work: string[] = [];
    let seeded = false;
    UniqueUserService.check = async () => {
        work.push('users');
    };
    UniqueMemberNumberService.check = async () => {
        work.push('members');
    };
    mock.module(new URL('../../src/helpers/EmailResumer.ts', import.meta.url), {
        namedExports: {
            async resumeEmails() {
                work.push('recovery');
            },
        },
    });
    mock.module('@stamhoofd/crons', {
        namedExports: {
            ...crons,
            startCrons() {
                work.push('crons');
                crons.startCrons();
            },
            async checkReadOnly() {
                work.push('seeds');
                return false;
            },
            markAllSeedsFinished() {
                seeded = true;
            },
        },
    });
    Migration.runAll = async () => {
        await pause('migration');
        if (params.get('fail') === side) throw new Error('Synthetic seed failure');
        return true;
    };

    let server: Server | undefined;
    RouterServer.prototype.listen = function (this: RouterServer) {
        server = this.server = createServer((req, res) => void this.requestListener(req, res));
        server.listen(0, '127.0.0.1');
    };
    const lifecycle = new ApplicationLifecycle('api', () => pause('closed', { seeded }));
    const ready = lifecycle.ready.bind(lifecycle);
    lifecycle.ready = async (listener) => {
        await ready(listener);
        void pause('started', { listening: server?.listening ?? false, work });
    };
    const { boot } = await import('../../src/boot.js');
    await boot({ killProcess: true, lifecycle });
    if (params.has('overlap')) {
        void exercisePool(scenario);
    }
    if (params.get('drain') === side) {
        const { setup } = await import('./session.js');
        setup(scenario);
    }
    process.once('SIGTERM', () => void pause('stopping'));
    const address = server?.address();
    return address && typeof address !== 'string' ? address.port : 0;
}

/**
 * Hold both connections in a two-connection pool until a third checkout queues.
 * The parent collects the MySQL thread IDs from every child before releasing
 * any `pool full` pause, so all pools must reach capacity at the same time.
 */
async function exercisePool({ pause }: Scenario) {
    await pause('fill pool');
    const db = Database.instance;
    const first = await db.getConnection();
    const second = await db.getConnection();
    db.pool.once('enqueue', () => {
        void pause('pool full', [first.threadId, second.threadId]).then(() => first.release());
    });
    const next = await db.getConnection();
    second.release();
    next.release();
    await pause('pool drained');
}
