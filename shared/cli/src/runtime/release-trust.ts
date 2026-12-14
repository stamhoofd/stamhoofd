import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { run, RunVerbosity } from './command-runner.js';
import { execResult } from './process.js';
import { listReleasePackages, releaseWorkflow } from './release-version.js';
import { getCliTelemetry } from './telemetry-context.js';
import { info, success, warning } from './ux.js';

function localNpm(cwd: string) {
    return path.join(cwd, 'node_modules/.bin/npm');
}

export async function configureTrust(
    cwd: string,
    requested: string[],
    dryRun: boolean,
): Promise<void> {
    const publicPackages = (await listReleasePackages(cwd)).map((p) => p.name);
    const unknown = requested.filter((name) => !publicPackages.includes(name));
    if (unknown.length > 0) {
        throw new Error(`Not a public workspace package: ${unknown.join(', ')}`);
    }
    const packages = requested.length > 0 ? requested : publicPackages;

    const signal = getCliTelemetry()?.signal;
    if (!dryRun) {
        const check = await checkTrustNpm(cwd);
        if (!check.ok) throw new Error(`${check.details}. ${check.manualFix}`);
    }

    const missing: string[] = [];
    const failed: string[] = [];
    let configured = 0;
    for (const name of packages) {
        signal?.throwIfAborted();
        if (!(await existsOnNpm(name, signal))) {
            missing.push(name);
            continue;
        }
        const args = [
            'trust',
            'github',
            name,
            '--repo',
            releaseWorkflow.repository,
            '--file',
            releaseWorkflow.file,
            '--env',
            releaseWorkflow.environment,
            '--allow-publish',
            '--yes',
        ];
        if (dryRun) {
            info(`Dry run: npm ${args.join(' ')}`);
            continue;
        }
        // npm asks for 2FA in the browser and waits for it, which needs the terminal itself.
        const result = await execResult(localNpm(cwd), args, { cwd, inheritStdio: true });
        if (result.code === 0) {
            configured += 1;
        } else {
            failed.push(name);
        }
        // npm rate limits trust calls; its documentation recommends 2 seconds between them.
        await sleep(2000, undefined, { signal });
    }

    if (!dryRun) {
        success(`Configured trusted publishing for ${configured} packages.`);
    }
    if (missing.length > 0) {
        warning(
            [
                `Not on npm yet, so trusted publishing cannot be configured: ${missing.join(', ')}`,
                'Publish them once by hand, then run this command again for them:',
                '  pnpm run build:shared && pnpm run build:backend:apps',
                `  pnpm ${missing.map((name) => `--filter ${name}`).join(' ')} publish --access public --no-git-checks`,
            ].join('\n'),
        );
    }
    if (failed.length > 0) {
        throw new Error(`Could not configure trusted publishing for: ${failed.join(', ')}`);
    }
}

export async function checkTrustNpm(cwd: string) {
    const { stdout, status } = await run(localNpm(cwd), ['--version'], {
        cwd,
        capture: true,
        allowFailure: true,
        verbosity: RunVerbosity.Quiet,
    });
    getCliTelemetry()?.signal.throwIfAborted();
    const version = stdout.trim();
    const [major, minor] = version.split('.').map(Number);
    if (status === 0 && (major > 11 || (major === 11 && minor >= 15))) {
        return { ok: true, details: version };
    }
    return {
        ok: false,
        details:
            status === 0
                ? `npm trust needs npm 11.15.0 or later (found ${version})`
                : 'Repository-local npm unavailable',
        manualFix: 'Run pnpm install at the repository root.',
    };
}

async function existsOnNpm(name: string, signal?: AbortSignal): Promise<boolean> {
    const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, {
        method: 'HEAD',
        signal,
    });
    if (response.status === 404) return false;
    if (!response.ok) {
        throw new Error(`Could not look up ${name} on npm (HTTP ${response.status}).`);
    }
    return true;
}
