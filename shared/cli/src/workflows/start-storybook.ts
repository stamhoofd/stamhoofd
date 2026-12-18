import { processError } from '@stamhoofd/node-opentelemetry-process';
import type { CliContext } from '../context/create-context.js';
import { buildShared } from '../runtime/monorepo-runner.js';
import { isPortAvailable } from '../runtime/port-probe.js';
import { execResult } from '../runtime/process.js';

const uiPackage = 'frontend/shared/ui';
const firstPort = 6006;
const lastPort = firstPort + 99;

/**
 * The first free port for Storybook, so every checkout can run its own.
 *
 * Storybook's own port detection misses a Storybook of another checkout on 127.0.0.1 and then
 * crashes on the occupied port. It does see ports taken on other addresses, and `--ci` lets it move
 * on from those without a prompt.
 */
export async function findStorybookPort(): Promise<number> {
    for (let port = firstPort; port <= lastPort; port++) {
        if (await isPortAvailable(port)) {
            return port;
        }
    }

    throw new Error(`No free port for Storybook between ${firstPort} and ${lastPort}.`);
}

export async function runStorybook(context: CliContext): Promise<void> {
    await buildShared(context);
    const port = await findStorybookPort();
    const result = await execResult(
        'pnpm',
        ['--dir', uiPackage, 'exec', 'storybook', 'dev', '--port', String(port), '--ci'],
        {
            cwd: context.rootDir,
            label: 'Running Storybook',
            output: 'always',
            processGroup: true,
            maxDiagnosticChars: Number.MAX_SAFE_INTEGER,
        },
    );
    if (result.code !== 0 && result.reason !== 'aborted')
        throw processError('Storybook failed.', 'storybook dev', result);
}
