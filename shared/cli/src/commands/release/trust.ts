import { Args } from '@oclif/core';
import { setTimeout as sleep } from 'node:timers/promises';
import { BaseCommand } from '../../base-command.js';
import { dryRunFlag } from '../../command-flags.js';
import { run, RunVerbosity } from '../../runtime/command-runner.js';
import { getRepositorySlug } from '../../runtime/release-notes.js';
import { listReleasePackages } from '../../runtime/release-version.js';
import { info, success, warning } from '../../runtime/ux.js';

/** The workflow and GitHub environment that publish to npm (.github/workflows/release.yml). */
export const releaseWorkflow = { file: 'release.yml', environment: 'npm' };

const minimumNpmVersion = [11, 15, 0];

export default class ReleaseTrust extends BaseCommand {
    static strict = false;
    static summary = 'Let the Release workflow publish packages to npm with trusted publishing';
    static description =
        'Configures npm trusted publishing (npm trust github) for every public package, or for the packages you name, so the Release workflow can publish them without a token. Needs npm 11.15 or later, a login with publish rights (npm login) and 2FA: npm asks for it once and lets you skip it for the next 5 minutes. npm can only configure packages that already exist, so the command lists the packages that still have to be published once by hand. A package that already has a trusted publisher reports an error and is left unchanged.';
    static examples = [
        'stam release trust --dry-run',
        'stam release trust',
        'stam release trust @stamhoofd/node-sql',
    ];

    static args = {
        packages: Args.string({ description: 'Package names (defaults to every public package)' }),
    };

    static flags = {
        'dry-run': dryRunFlag,
    };

    async run(): Promise<void> {
        const { argv, flags, context } = await this.parseWithContext(ReleaseTrust);
        const cwd = context.rootDir;
        const repository = await getRepositorySlug(cwd);
        if (!repository) {
            throw new Error('Could not determine the GitHub repository from the origin remote.');
        }

        const publicPackages = (await listReleasePackages(cwd)).map((p) => p.name);
        const requested = argv as string[];
        const unknown = requested.filter((name) => !publicPackages.includes(name));
        if (unknown.length > 0) {
            throw new Error(`Not a public workspace package: ${unknown.join(', ')}`);
        }
        const packages = requested.length > 0 ? requested : publicPackages;

        if (!flags['dry-run']) {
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
                repository,
                '--file',
                releaseWorkflow.file,
                '--env',
                releaseWorkflow.environment,
                '--allow-publish',
                '--yes',
            ];
            if (flags['dry-run']) {
                info(`Dry run: npm ${args.join(' ')}`);
                continue;
            }
            try {
                // Not captured: the first call asks for 2FA.
                await run('npm', args, { cwd, verbosity: RunVerbosity.Output });
                configured += 1;
            } catch {
                failed.push(name);
            }
            // npm rate limits trust calls; its documentation recommends 2 seconds between them.
            await sleep(2000);
        }

        if (!flags['dry-run']) {
            success(`Configured trusted publishing for ${configured} packages.`);
        }
        if (failed.length > 0) {
            warning(`Failed: ${failed.join(', ')}`);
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
