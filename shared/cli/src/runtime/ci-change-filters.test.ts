import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const workflow = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');

type WorkspacePackage = { name: string; directory: string; dependencies: string[] };

const workspacePackages = readWorkspacePackages();
const pathFilters = readPathFilters();
const stackScript = readStackScript();
const testJobs = readTurboTestJobs();

describe('CI change filters', () => {
    it('finds the turbo test jobs', () => {
        expect(testJobs.map((job) => job.flag).sort()).toEqual([
            'backend_shared',
            'frontend',
            'shared',
        ]);
    });

    // A turbo test job must run whenever one of the workspace packages its tests load changes.
    describe.each(testJobs)('$flag', ({ flag, filters }) => {
        const directories = dependencyDirectories(filters);

        it('paths-filter matches every dependency', () => {
            const missing = directories.filter((directory) => {
                const file = `${directory}/src/index.ts`;
                return !pathFilters[flag]
                    .concat(pathFilters.ci)
                    .some((glob) => path.matchesGlob(file, glob));
            });
            expect(missing).toEqual([]);
        });

        it('stack filter matches every dependency', () => {
            const missing = directories.filter((directory) => {
                const flags = runStackScript(`${directory}/src/index.ts`);
                return flags[flag] !== 'true' && flags.ci !== 'true';
            });
            expect(missing).toEqual([]);
        });
    });
});

function readWorkspacePackages(): WorkspacePackage[] {
    const config = readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8');
    const globs = [
        ...config
            .split('packages:\n')[1]
            .split(/^\S/m)[0]
            .matchAll(/^ {4}- '(.+)'$/gm),
    ].map((match) => match[1]);
    const directories = globs.flatMap((glob) => {
        if (!glob.endsWith('/*')) {
            return [glob];
        }
        const parent = glob.slice(0, -2);
        return readdirSync(path.join(root, parent)).map((name) => `${parent}/${name}`);
    });

    return directories
        .filter((directory) => existsSync(path.join(root, directory, 'package.json')))
        .map((directory) => {
            const json = JSON.parse(
                readFileSync(path.join(root, directory, 'package.json'), 'utf8'),
            );
            return {
                name: json.name,
                directory,
                dependencies: Object.keys({
                    ...json.dependencies,
                    ...json.devDependencies,
                    ...json.peerDependencies,
                    ...json.optionalDependencies,
                }),
            };
        });
}

function readPathFilters(): Record<string, string[]> {
    const block = workflow.split('                  filters: |\n')[1].split('\n\n')[0];
    const filters: Record<string, string[]> = {};
    let current: string[] = [];
    for (const line of block.split('\n')) {
        const name = line.match(/^ {22}(\w+):$/)?.[1];
        if (name) {
            current = filters[name] = [];
            continue;
        }
        const glob = line.match(/^ {24}- '(.+)'$/)?.[1];
        if (glob) {
            current.push(glob);
        }
    }
    return filters;
}

function readStackScript(): string {
    const lines = workflow
        .split('              id: changed_stack\n')[1]
        .split('              run: |\n')[1]
        .split('\n\n            #')[0]
        .replace(/^ {18}/gm, '')
        .split('\n');
    // The test writes the changed files itself instead of diffing commits.
    if (!lines[0].startsWith('git diff ')) {
        throw new Error(`Unexpected first line of the stack filter: ${lines[0]}`);
    }
    return lines.slice(1).join('\n');
}

function readTurboTestJobs(): { flag: string; filters: string[] }[] {
    return workflow
        .split(/^ {4}job_\w+:\n/m)
        .slice(1)
        .flatMap((job) => {
            const command = job.match(/^ {14}run: (pnpm exec turbo run test .*)$/m)?.[1];
            if (!command) {
                return [];
            }
            const flag = job.match(/needs\.job_setup\.outputs\.changed_(\w+) == 'true'/)![1];
            const filters = [...command.matchAll(/--filter='?([^'\s]+)'?/g)].map(
                (match) => match[1],
            );
            return [{ flag, filters }];
        });
}

function dependencyDirectories(filters: string[]): string[] {
    const byName = new Map(workspacePackages.map((pkg) => [pkg.name, pkg]));
    const pending = workspacePackages.filter((pkg) =>
        filters.some((filter) =>
            filter.startsWith('./')
                ? path.matchesGlob(pkg.directory, filter.slice(2))
                : pkg.name === filter || pkg.name.endsWith(`/${filter}`),
        ),
    );
    if (pending.length === 0) {
        throw new Error(`No workspace packages match ${filters.join(' ')}`);
    }

    const seen = new Set<WorkspacePackage>();
    while (pending.length) {
        const pkg = pending.pop()!;
        if (seen.has(pkg)) {
            continue;
        }
        seen.add(pkg);
        pending.push(...pkg.dependencies.flatMap((name) => byName.get(name) ?? []));
    }
    return [...seen].map((pkg) => pkg.directory).sort();
}

function runStackScript(file: string): Record<string, string> {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'ci-change-filters-'));
    try {
        writeFileSync(path.join(directory, 'stack-files'), `${file}\0`);
        writeFileSync(path.join(directory, 'output'), '');
        // eslint-disable-next-line node-security/no-dynamic-command-string -- Executes the repository's CI shell script; test inputs are passed through files.
        execFileSync('bash', ['-e', '-o', 'pipefail', '-c', stackScript], {
            env: {
                ...process.env,
                RUNNER_TEMP: directory,
                GITHUB_OUTPUT: path.join(directory, 'output'),
            },
        });
        const output = readFileSync(path.join(directory, 'output'), 'utf8');
        return Object.fromEntries(
            output
                .trim()
                .split('\n')
                .map((line) => line.split('=')),
        );
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}
