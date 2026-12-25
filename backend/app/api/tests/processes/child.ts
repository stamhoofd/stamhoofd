import '@stamhoofd/test-utils/environment';
import nock from 'nock';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { TestUtils } from '@stamhoofd/test-utils';
import type { Command } from './pair.js';

process.once('disconnect', () => process.exit());
nock.disableNetConnect();

const [config] = (await once(process, 'message')) as [Extract<Command, { type: 'start' }>];
if (config.environment.environment !== 'test') {
    throw new Error('Expected test environment');
}
Object.assign(STAMHOOFD, config.environment);

const { EmailMocker } = await import('@stamhoofd/email');
EmailMocker.infect();
await TestUtils.beforeAll();
const { FileStorageMocker } = await import('../helpers/FileStorageMocker.js');
new FileStorageMocker().start();

let sequence = 0;
const pending = new Map<number, () => void>();
process.on('message', (command: Command) => {
    if (command.type === 'release') {
        pending.get(command.id)?.();
        pending.delete(command.id);
    }
});

/** Call from a scenario module at the exact operation the test needs to control. */
function pause(name: string, data?: unknown) {
    return new Promise<void>((resolve) => {
        const id = ++sequence;
        pending.set(id, resolve);
        process.send!({ name, id, data });
    });
}

async function start() {
    let scenario;
    if (config.scenario) {
        if (
            !/^file:/.test(config.scenario) ||
            !config.scenario.startsWith(new URL('./', import.meta.url).href) ||
            !new URL(config.scenario).pathname.endsWith('.ts')
        ) {
            throw new Error('Expected a local scenario under tests/processes');
        }
        // eslint-disable-next-line node-security/no-unsafe-dynamic-require, no-unsanitized/method -- Local test module selected by the parent before the listener starts.
        scenario = await import(config.scenario);
    }
    const context = { pause, side: config.side };
    if (scenario?.boot) {
        return scenario.boot(context);
    }

    const { createApiRouter } = await import('../../src/boot.js');
    const { GlobalHelper } = await import('../../src/helpers/GlobalHelper.js');
    await GlobalHelper.load();
    const router = await createApiRouter();
    await scenario?.setup(context);

    const server = createServer((req, res) => void router.requestListener(req, res));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
        throw new Error('Missing API port');
    }
    return address.port;
}
process.send!({ name: 'ready', data: await start() });
