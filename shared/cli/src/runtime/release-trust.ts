import { setTimeout as sleep } from 'node:timers/promises';
import { run, RunVerbosity } from './command-runner.js';
import { execResult } from './process.js';
import { listReleasePackages, releaseWorkflow } from './release-version.js';
import { info, success, warning } from './ux.js';

const minimumNpmVersion = [11, 15, 0];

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

    if (!dryRun) {
        await assertNpmVersion(cwd);
    }

    const missing: string[] = [];
    const failed: string[] = [];
    let configured = 0;
    for (const name of packages) {
        if (!(await existsOnNpm(name))) {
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
        const result = await execResult('npm', args, { cwd, inheritStdio: true });
        if (result.code === 0) {
            configured += 1;
        } else {
            failed.push(name);
        }
        // npm rate limits trust calls; its documentation recommends 2 seconds between them.
        await sleep(2000);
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

async function assertNpmVersion(cwd: string): Promise<void> {
    const { stdout } = await run('npm', ['--version'], {
        cwd,
        capture: true,
        verbosity: RunVerbosity.Quiet,
    });
    const version = stdout.trim().split('.').map(Number);
    for (let i = 0; i < minimumNpmVersion.length; i++) {
        if ((version[i] ?? 0) > minimumNpmVersion[i]) return;
        if ((version[i] ?? 0) < minimumNpmVersion[i]) {
            throw new Error(
                `npm trust needs npm ${minimumNpmVersion.join('.')} or later (found ${stdout.trim()}). Install it with: npm install --global npm@11`,
            );
        }
    }
}

async function existsOnNpm(name: string): Promise<boolean> {
    const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, {
        method: 'HEAD',
    });
    if (response.status === 404) return false;
    if (!response.ok) {
        throw new Error(`Could not look up ${name} on npm (HTTP ${response.status}).`);
    }
    return true;
}
