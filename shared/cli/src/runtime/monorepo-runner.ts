import { processError } from '@stamhoofd/node-opentelemetry-process';
import { assertInstalledDependencies } from './installed-dependencies.js';
import { execResult } from './process.js';
import { withCliCleanup } from './telemetry.js';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBackendEnv } from '../config/build-config.js';
import type { MysqlTarget } from '../config/mysql-mode.js';
import {
    localMysqlNotRunningMessage,
    MysqlMode,
    mysqlConnection,
    resolveMysqlTarget,
} from '../config/mysql-mode.js';
import {
    caddyRootCaPath,
    localhostPort,
    localhostPortMappingDynamic,
    mysqlImage,
    mysqlInternalPort,
    mysqlRootPassword,
    mysqlServerArgs,
} from '../config/shared-service-config.js';
import {
    buildPlaywrightDatabasePrefix,
    buildUnitTestDatabaseNames,
    playwrightClearDatabasesVariable,
    playwrightDatabasePrefixVariable,
    testDatabasePasswordVariable,
    testDatabaseUserVariable,
    testDatabaseVariable,
    testStatisticsDatabaseVariable,
    unitTestDatabaseBaseNames,
} from '../config/test-database-config.js';
import type { CliContext } from '../context/create-context.js';
import { buildPorts } from '../context/ports.js';
import { CaddyService } from '../services/definitions/caddy-service.js';
import * as docker from '../services/docker.js';
import { mysqlServiceFor } from '../services/registry.js';
import { startSharedServices } from '../services/shared-services.js';
import { run, RunVerbosity } from './command-runner.js';
import type { RunOptions } from './command-runner.js';
import {
    createDatabaseStatement,
    developmentMysqlServer,
    dropDatabaseStatement,
    runMysqlStatements,
} from './mysql-client.js';
import { mysqlSettingsWarning, removeLeftoverBinaryLogs } from './mysql-settings.js';
import { runValidation } from './validation.js';
import { step, warning } from './ux.js';
import { isPortListening } from './port-probe.js';

/**
 * The MySQL containers of the `per-run` MySQL mode: the unit tests (`test`) and the e2e tests each
 * get their own, so a unit run and an e2e run never wait for or wipe each other's data.
 */
const testMysqlKinds = {
    test: 'test MySQL',
    e2e: 'e2e MySQL',
} as const;

type TestMysqlKind = keyof typeof testMysqlKinds;

// Namespace the test MySQL containers + data volumes by instance so each git worktree gets its own
// and tests can run in parallel across worktrees. The primary worktree keeps the historical
// `stamhoofd-*` names (its instance name is `stamhoofd`). The data volume persists between runs (so
// initialized data + applied migrations are reused); the container itself is shut down after the run
// and `--clear` wipes the volume for a fresh start.
function testMysqlNames(
    context: CliContext,
    kind: TestMysqlKind,
): { container: string; volume: string } {
    const container = `${context.instance.name}-${kind}-mysql`;
    return {
        container,
        volume: `${container}-data`,
    };
}

export type UnitTestPackage = {
    /** Short name used on the command line, e.g. `stam test api`. Matches the package folder name. */
    name: string;
    /** Path to the package relative to the repo root. */
    path: string;
    /** Whether the package's tests connect to MySQL (checked via its vitest setup files). */
    needsDatabase: boolean;
};

// The unit-test packages that `stam test unit` runs. To add a package: give it a `test` script that
// runs vitest, then add it here with the correct `needsDatabase` (true if its vitest setup/tests
// query `Database` from @stamhoofd/node-database).
export const unitTestPackages: UnitTestPackage[] = [
    {
        name: 'opentelemetry-terminal',
        path: 'packages/node/opentelemetry-terminal',
        needsDatabase: false,
    },
    { name: 'terminal', path: 'packages/node/terminal', needsDatabase: false },
    {
        name: 'opentelemetry-process',
        path: 'packages/node/opentelemetry-process',
        needsDatabase: false,
    },
    { name: 'observability', path: 'packages/node/observability', needsDatabase: false },
    { name: 'node-application', path: 'packages/node/application', needsDatabase: false },
    { name: 'node-endpoints', path: 'packages/node/endpoints', needsDatabase: false },
    {
        name: 'application-production',
        path: 'packages/node/application-production',
        needsDatabase: false,
    },
    {
        name: 'opentelemetry-decorators',
        path: 'packages/common/opentelemetry-decorators',
        needsDatabase: false,
    },
    { name: 'errors', path: 'packages/common/errors', needsDatabase: false },
    { name: 'encoding', path: 'packages/common/encoding', needsDatabase: false },
    { name: 'common-networking', path: 'packages/common/networking', needsDatabase: false },
    { name: 'backend-middleware', path: 'backend/shared/middleware', needsDatabase: false },
    { name: 'database', path: 'packages/node/database', needsDatabase: true },
    { name: 'navigation', path: 'packages/browser/navigation', needsDatabase: false },
    { name: 'cli', path: 'shared/cli', needsDatabase: false },
    ...(existsSync(fileURLToPath(new URL('../../../../devops/package.json', import.meta.url)))
        ? [{ name: 'devops', path: 'devops', needsDatabase: false }]
        : []),
    { name: 'i18n-uuid', path: '.development/i18n-uuid', needsDatabase: false },
    { name: 'metabase', path: 'shared/metabase', needsDatabase: false },
    { name: 'filters', path: 'packages/common/filters', needsDatabase: false },
    { name: 'structures', path: 'shared/structures', needsDatabase: false },
    { name: 'object-differ', path: 'shared/object-differ', needsDatabase: false },
    { name: 'encryption', path: 'shared/encryption', needsDatabase: false },
    { name: 'signed-pdf', path: 'shared/signed-pdf', needsDatabase: false },
    { name: 'pdf-parse', path: 'shared/pdf-parse', needsDatabase: false },
    { name: 'judicial-record-check', path: 'shared/judicial-record-check', needsDatabase: false },
    { name: 'sgv', path: 'shared/sgv', needsDatabase: false },
    { name: 'stdsync', path: 'shared/stdsync', needsDatabase: false },
    { name: 'eslint', path: 'shared/eslint', needsDatabase: false },
    { name: 'utility', path: 'shared/utility', needsDatabase: false },
    { name: 'test-utils', path: 'shared/test-utils', needsDatabase: false },
    { name: 'vite-config', path: 'frontend/shared/vite-config', needsDatabase: false },
    { name: 'queues', path: 'backend/shared/queues', needsDatabase: false },
    { name: 'logging', path: 'backend/shared/logging', needsDatabase: false },
    { name: 'models', path: 'backend/shared/models', needsDatabase: true },
    {
        name: 'certificate-revocation',
        path: 'backend/shared/certificate-revocation',
        needsDatabase: false,
    },
    { name: 'vies', path: 'backend/shared/vies', needsDatabase: true },
    { name: 'sql', path: 'packages/node/sql', needsDatabase: true },
    { name: 'renderer', path: 'backend/app/renderer', needsDatabase: false },
    { name: 'redirecter', path: 'backend/app/redirecter', needsDatabase: false },
    { name: 'statistics-syncer', path: 'backend/app/statistics-syncer', needsDatabase: true },
    { name: 'backup', path: 'backend/app/backup', needsDatabase: false },
    { name: 'api', path: 'backend/app/api', needsDatabase: true },
    // Browser tests (vitest browser mode); need a Playwright Chromium: `pnpm --dir tests/playwright exec playwright install chromium`.
    { name: 'ui', path: 'frontend/shared/ui', needsDatabase: false },
    { name: 'web-environment', path: 'frontend/shared/web-environment', needsDatabase: false },
    { name: 'components', path: 'frontend/shared/components', needsDatabase: false },
    { name: 'networking', path: 'frontend/shared/networking', needsDatabase: false },
    { name: 'sgv-frontend', path: 'frontend/shared/sgv', needsDatabase: false },
    { name: 'notifications', path: 'frontend/shared/notifications', needsDatabase: false },
    { name: 'platform', path: 'frontend/shared/platform', needsDatabase: false },
    { name: 'session', path: 'frontend/shared/session', needsDatabase: false },
    { name: 'application', path: 'frontend/shared/application', needsDatabase: false },
    { name: 'security-keys', path: 'frontend/shared/security-keys', needsDatabase: false },
    { name: 'pdf-viewer', path: 'frontend/shared/pdf-viewer', needsDatabase: false },
];
export const coverageTestPackages: UnitTestPackage[] = [
    { name: 'i18n-uuid', path: '.development/i18n-uuid', needsDatabase: false },
    ...unitTestPackages.filter((pkg) =>
        [
            'errors',
            'encoding',
            'common-networking',
            'database',
            'navigation',
            'metabase',
            'filters',
            'structures',
            'object-differ',
            'utility',
            'queues',
            'models',
            'vies',
            'sql',
            'renderer',
            'redirecter',
            'statistics-syncer',
            'api',
        ].includes(pkg.name),
    ),
];
const sharedBuildReadyFile = `.development/cli/generated/shared-build-${process.pid}.ready`;

function turboOutputArgs(context: CliContext): string[] {
    return (context.verbosity ?? (context.verbose ? RunVerbosity.Output : RunVerbosity.Command)) ===
        RunVerbosity.Output
        ? []
        : ['--output-logs=errors-only'];
}

export async function buildShared(context: CliContext): Promise<void> {
    // Without this, a pull that added a workspace dependency without `pnpm install` only fails later, as an import a bundler can not resolve
    await assertInstalledDependencies(context.rootDir);
    await runValidation(context, 'Shared build', [
        'run',
        'build:shared',
        ...turboOutputArgs(context),
    ]);
}

export async function buildAll(context: CliContext): Promise<void> {
    await buildShared(context);
    await runValidation(
        context,
        'Application builds',
        [
            'exec',
            'turbo',
            'run',
            'build',
            '--env-mode=loose',
            '--filter=@stamhoofd/backend',
            '--filter=@stamhoofd/backend-renderer',
            '--filter=@stamhoofd/backend-statistics-syncer',
            '--filter=@stamhoofd/web-app',
            '--filter=@stamhoofd/webshop',
            ...turboOutputArgs(context),
        ],
        { env: { STAMHOOFD_ENV: context.env } },
    );
}

export async function format(
    context: Pick<CliContext, 'rootDir'>,
    fix: boolean,
    verbosity = RunVerbosity.Output,
    files?: readonly string[],
) {
    if (files?.length === 0) return;
    // Prefix paths so positional file names cannot be confused with options or exclude patterns.
    const paths = files?.map((file) => `./${path.relative(context.rootDir, file)}`);
    const options: RunOptions = {
        cwd: context.rootDir,
        verbosity,
        output: verbosity === RunVerbosity.Output ? 'always' : 'on-failure',
    };
    await run(
        'pnpm',
        [
            'exec',
            'oxfmt',
            fix ? '--write' : '--check',
            ...(paths ? ['--no-error-on-unmatched-pattern', '--', ...paths] : []),
        ],
        options,
    );
    await run(
        'node',
        [
            path.join(context.rootDir, 'shared/eslint/bin/format.mjs'),
            ...(fix ? ['--fix'] : []),
            ...(paths ? ['--', ...paths] : []),
        ],
        options,
    );
}

export async function lint(
    context: CliContext,
    filters: string[] = [],
    fix = false,
): Promise<void> {
    // Fixes modify source files, which Turbo's check cache does not restore.
    await runValidation(context, 'Lint', [
        'run',
        'lint',
        ...filters.map((filter) => `--filter=${filter}`),
        ...turboOutputArgs(context),
        ...(fix ? ['--cache=local:,remote:', '--', '--fix'] : []),
    ]);
}

export async function typecheck(context: CliContext, filters: string[] = []): Promise<void> {
    await runValidation(context, 'Typecheck', [
        // The root script checks the whole frontend at once, a selection runs the scripts of the packages
        ...(filters.length > 0 ? ['exec', 'turbo', 'run'] : ['run']),
        'typecheck',
        ...filters.map((filter) => `--filter=${filter}`),
        ...turboOutputArgs(context),
    ]);
}

export async function migrate(context: CliContext): Promise<void> {
    await run('pnpm', ['run', 'migrate'], {
        cwd: context.rootDir,
        env: { ...buildBackendEnv(context) },
        verbosity: context.verbosity ?? RunVerbosity.Output,
    });
}

const statisticsSyncerPackage = 'backend/app/statistics-syncer';

/**
 * Bring the platform statistics database of the selected environment up to date. Only that database:
 * it keeps a migration history of its own, owned by the syncer that writes into it.
 */
export async function migratePlatformStatistics(context: CliContext): Promise<void> {
    await buildShared(context);
    await run('pnpm', ['--dir', statisticsSyncerPackage, 'run', 'migrations'], {
        cwd: context.rootDir,
        env: { ...buildBackendEnv(context) },
        verbosity: context.verbosity ?? RunVerbosity.Output,
    });
}

/**
 * Run the statistics syncer until it is stopped, so the platform statistics keep following the
 * administration. In development every cron tick syncs, so this syncs continuously.
 */
export async function runPlatformStatisticsSync(context: CliContext): Promise<void> {
    const result = await execResult('pnpm', ['--dir', statisticsSyncerPackage, 'run', 'start'], {
        cwd: context.rootDir,
        env: { ...process.env, ...buildBackendEnv(context) },
        label: 'Running statistics syncer',
        output: 'always',
        processGroup: true,
        maxDiagnosticChars: Number.MAX_SAFE_INTEGER,
    });
    if (result.code !== 0 && result.reason !== 'aborted')
        throw processError('Statistics syncer failed.', 'pnpm start', result);
}

export type UnitTestOptions = {
    /** Packages to run. Defaults to every unit-test package. */
    packages?: UnitTestPackage[];
    /** Vitest filename filters (substring match on the test file path). */
    fileFilters?: string[];
    /** Vitest `-t` test-name pattern. */
    testNamePattern?: string;
    /** Overwrite the stored snapshots and screenshots with the current result. */
    update?: boolean;
    ci?: boolean;
    /** Skip the automatic `build:shared` step. */
    skipBuild?: boolean;
    /** Start from empty test databases: drops the data volume, or this worktree's databases. */
    clear?: boolean;
    /** The MySQL to use. Defaults to the MySQL mode of this computer. */
    mysql?: MysqlTarget;
    coverage?: boolean;
    /** Vitest shard selection; each shard must run on a separate machine/worktree. */
    shard?: string;
    /** JSON report path for a single package, in addition to the console reporter. */
    jsonReport?: string;
};

export async function runUnitTests(
    context: CliContext,
    options: UnitTestOptions = {},
): Promise<void> {
    const packages = options.packages ?? unitTestPackages;
    if (packages.length === 0) {
        throw new Error('No test packages selected.');
    }
    if (options.jsonReport !== undefined && packages.length !== 1) {
        throw new Error('--json-report requires a single package');
    }

    if (!options.skipBuild) {
        await buildShared(context);
    }

    const mysql = options.mysql ?? resolveMysqlTarget();
    const needsDatabase = packages.some((pkg) => pkg.needsDatabase);
    const databaseEnv = needsDatabase
        ? await prepareUnitTestDatabase(context, mysql, options.clear ?? false)
        : {};

    // With multiple packages a filename/test-name filter will legitimately match nothing in some of
    // them, so don't let an empty package fail the whole run.
    const passWithNoTests = packages.length > 1;

    try {
        for (const pkg of packages) {
            const args = ['exec', 'vitest', 'run'];
            const verbose =
                (context.verbosity ??
                    (context.verbose ? RunVerbosity.Output : RunVerbosity.Command)) ===
                RunVerbosity.Output;
            if (!verbose) args.push('--silent=passed-only', '--reporter=dot');
            args.push(
                `--reporter=${fileURLToPath(new URL('./vitest-progress-reporter.js', import.meta.url))}`,
            );
            if (options.shard !== undefined) {
                args.push('--shard', options.shard);
            }
            if (options.jsonReport !== undefined) {
                args.push(
                    ...(verbose ? ['--reporter=default'] : []),
                    '--reporter=json',
                    `--outputFile=${options.jsonReport}`,
                );
            }
            if (options.coverage) {
                args.push('--coverage');
            }
            if (passWithNoTests) {
                args.push('--passWithNoTests');
            }
            if (options.testNamePattern) {
                args.push('-t', options.testNamePattern);
            }
            if (options.update) {
                // With its value, because the next argument would become that
                args.push('--update=all');
            }
            args.push(...(options.fileFilters ?? []));
            if (verbose && options.jsonReport === undefined) args.push('--reporter=default');
            await runValidation(context, `Tests: ${pkg.name}`, args, {
                cwd: path.join(context.rootDir, pkg.path),
                env: {
                    DB_PORT: undefined,
                    ...databaseEnv,
                    CI: options.ci ? 'true' : undefined,
                    STAMHOOFD_BROWSER_TEST_PORT: String(buildPorts(context).browserTest),
                },
                tests: true,
            });
        }
    } finally {
        // Shut down the container after the run; the data volume is kept for the next run. A shared
        // or local MySQL keeps running: other worktrees may be using it.
        if (needsDatabase && mysql.mode === MysqlMode.PerRun) {
            await withCliCleanup(() =>
                step('Test database cleanup', () =>
                    docker.removeContainer(
                        testMysqlNames(context, 'test').container,
                        context.verbose,
                    ),
                ),
            );
        }
    }
}

export async function testUnit(
    context: CliContext,
    options: { ci: boolean; mysql?: MysqlTarget },
): Promise<void> {
    await runUnitTests(context, options);
}

export async function testE2e(
    context: CliContext,
    options: {
        ci: boolean;
        clear: boolean;
        extra?: boolean;
        ui: boolean;
        workers?: number;
        shard?: string;
        grep?: string;
        skipBuild?: boolean;
        /** The MySQL to use. Defaults to the MySQL mode of this computer. */
        mysql?: MysqlTarget;
    },
): Promise<void> {
    const mysql = options.mysql ?? resolveMysqlTarget();
    const databaseEnv = await prepareE2eDatabase(context, mysql, options.clear);
    let shouldRestoreCaddy = false;
    if (!options.skipBuild) {
        await buildShared(context);
    }
    try {
        await startSharedServices(context, { mysql });
        shouldRestoreCaddy = true;
        if (!options.skipBuild) {
            await runValidation(
                context,
                'E2E backend preparation',
                ['--dir', 'backend/app/api', 'run', 'build:playwright:pre'],
                { env: databaseEnv },
            );
        }
        const args = [
            '--dir',
            'tests/playwright',
            'run',
            'test',
            ...(options.ui ? ['--ui'] : []),
            ...(options.grep === undefined ? [] : ['--grep', options.grep]),
            ...(options.workers === undefined ? [] : ['--workers', String(options.workers)]),
            ...(options.shard === undefined ? [] : ['--shard', options.shard]),
        ];
        const runOptions = {
            cwd: context.rootDir,
            env: {
                ...databaseEnv,
                CI: options.ci ? 'true' : undefined,
                NODE_EXTRA_CA_CERTS: caddyRootCaPath(),
                PLAYWRIGHT_INCLUDE_EXTRA: options.extra ? '1' : undefined,
                PLAYWRIGHT_WORKER_COUNT:
                    options.workers === undefined ? undefined : String(options.workers),
                PLAYWRIGHT_VERBOSE: context.verbose ? '1' : undefined,
                STAMHOOFD_SKIP_FRONTEND_BUILD: options.skipBuild ? 'true' : undefined,
            },
        };
        if (options.ui) {
            await run('pnpm', args, { ...runOptions, verbosity: RunVerbosity.Output });
        } else {
            await runValidation(context, 'E2E tests', args, { ...runOptions, tests: true });
        }
    } finally {
        // Shut down the e2e MySQL container after the run; the data volume is kept for the next run.
        // A shared or local MySQL keeps running: other worktrees may be using it.
        await withCliCleanup(() =>
            step('E2E cleanup', async () => {
                if (mysql.mode === MysqlMode.PerRun) {
                    await docker.removeContainer(
                        testMysqlNames(context, 'e2e').container,
                        context.verbose,
                    );
                }
                if (shouldRestoreCaddy) {
                    try {
                        await CaddyService.reload(context);
                    } catch (error) {
                        console.warn(
                            `Failed to restore shared Caddy config: ${error instanceof Error ? error.message : String(error)}`,
                        );
                    }
                }
            }),
        );
    }
}

export async function cleanBuild(
    context: CliContext,
    options: { dryRun?: boolean } = {},
): Promise<void> {
    const roots = [
        'tests',
        'shared',
        'packages/common',
        'packages/node',
        'packages/browser',
        'frontend/app',
        'frontend/shared',
        'backend/shared',
        'backend/app',
        '.development',
    ];

    if (options.dryRun) {
        console.log(
            'Would remove dist, dist-types, dist-playwright, and TypeScript build metadata from:',
        );
        roots.forEach((root) => console.log(`  ${root}/*`));
        return;
    }

    for (const root of roots) {
        await cleanPackageChildren(path.join(context.rootDir, root));
    }
}

/**
 * Builds the source-watcher command used by development supervision.
 * @param verbose - Whether Turbo should replay cached build logs.
 * @returns A shell command invoking the owned event-emitting runner on each edit.
 * @remarks Turbo owns package ordering. The session-specific ready marker is
 * written only after success; compiler failures leave the watcher alive.
 */
export function sharedBuildWatchCommand(verbose = false): string {
    // Keep fresh compiler output (including warnings), but avoid replaying old logs on cache hits.
    const logs = verbose ? ' --verbose' : '';
    // `exec` replaces nodemon's shell, so stopping can't leave a new build running. See backendDevCommand.
    return `mkdir -p .development/cli/generated && rm -f ${sharedBuildReadyFile} && pnpm exec nodemon --quiet --signal SIGTERM --watch shared --watch backend/shared --watch packages/common --watch packages/node --watch packages/browser --watch backend/stamhoofd.d.ts --watch turbo.jsonc --watch tsconfig.base.json --watch tsconfig.test.json --watch tsconfig.runtime.json --watch tsconfig.types.json --watch jest-extended.d.ts --ignore './shared/*/dist/' --ignore './backend/shared/*/dist/' --ignore './shared/*/dist-types/' --ignore './backend/shared/*/dist-types/' --ignore './packages/*/*/dist/' --ignore './packages/*/*/dist-types/' --ext .ts,.vue,.scss,.css,.json,.jsonc,.sql,.mjs,.js --exec 'exec node packages/node/dev-tools/dist/shared-build.js ${sharedBuildReadyFile}${logs}'`;
}

export function sharedBuildReadyCommand(): string {
    return `wait-on ${sharedBuildReadyFile} shared/cli/dist/index.js shared/locales/dist-types/index.d.ts`;
}

async function cleanPackageChildren(root: string): Promise<void> {
    let entries: string[];
    try {
        entries = await fs.readdir(root);
    } catch {
        return;
    }

    await Promise.all(
        entries.map(async (entry) => {
            const packagePath = path.join(root, entry);
            const stat = await fs.stat(packagePath).catch(() => undefined);
            if (!stat?.isDirectory()) {
                return;
            }
            await fs.rm(path.join(packagePath, 'dist'), { recursive: true, force: true });
            await fs.rm(path.join(packagePath, 'dist-types'), { recursive: true, force: true });
            await fs.rm(path.join(packagePath, 'dist-playwright'), {
                recursive: true,
                force: true,
            });
            await removeTsBuildInfo(packagePath);
            await removeTsBuildInfo(path.join(packagePath, '.cache'));
        }),
    );
}

async function removeTsBuildInfo(packagePath: string): Promise<void> {
    const entries = await fs.readdir(packagePath).catch(() => []);
    await Promise.all(
        entries
            .filter((entry) => entry.endsWith('.tsbuildinfo'))
            .map((entry) => fs.rm(path.join(packagePath, entry), { force: true })),
    );
}

// Ensure a MySQL container is running off a persistent named volume (reused across runs so the data
// dir + migrations don't have to be reinitialized), create the `stamhoofd-tests` database, and
// return the mapped host port. `clear` first drops the container + volume for a fresh start. Only
// used in the `per-run` MySQL mode.
async function ensureTestMysql(
    context: CliContext,
    names: { container: string; volume: string },
    clear: boolean,
): Promise<string> {
    const { container, volume } = names;
    if (clear) {
        await docker.removeContainer(container, context.verbose);
        await docker.removeVolume(volume, context.verbose);
    }

    const created = !(await docker.containerIsRunning(container));
    if (created) {
        await docker.removeContainer(container, context.verbose);
        await docker.createVolume(volume, context.verbose);
        await docker.run(
            [
                'run',
                '-d',
                '--name',
                container,
                '-e',
                `MYSQL_ROOT_PASSWORD=${mysqlRootPassword}`,
                '-p',
                localhostPortMappingDynamic(mysqlInternalPort),
                '-v',
                `${volume}:/var/lib/mysql`,
                process.env.CI_MYSQL_IMAGE ?? mysqlImage,
                ...mysqlServerArgs(),
            ],
            {
                verbosity:
                    context.verbosity === RunVerbosity.Output
                        ? RunVerbosity.Command
                        : (context.verbosity ?? RunVerbosity.Quiet),
            },
        );
    }

    await docker.waitForMysql(container);
    if (created) {
        // Volumes from before binary logging was turned off still hold its logs.
        await removeLeftoverBinaryLogs(container);
    }
    await runMysqlStatements(
        { kind: 'container', container },
        [createDatabaseStatement(unitTestDatabaseBaseNames.main)],
        { verbosity: mysqlStatementVerbosity(context) },
    );

    const port = await docker.run(['port', container, '3306/tcp'], {
        capture: true,
        verbosity:
            context.verbosity === RunVerbosity.Output
                ? RunVerbosity.Command
                : (context.verbosity ?? RunVerbosity.Quiet),
    });
    const dbPort = port.stdout.trim().split(':').at(-1);
    if (!dbPort) {
        throw new Error(`Could not determine test MySQL port for ${container}.`);
    }
    return dbPort;
}

/**
 * Start the MySQL container of a test kind and return the host port it is mapped to.
 */
async function startTestMysql(
    context: CliContext,
    kind: TestMysqlKind,
    clear: boolean,
): Promise<string> {
    const names = testMysqlNames(context, kind);
    const label = testMysqlKinds[kind];
    return step(clear ? `Preparing fresh ${label}` : `Preparing ${label}`, () =>
        ensureTestMysql(context, names, clear),
    );
}

/**
 * Get the MySQL of a unit test run ready and return the environment the tests need to reach it. A
 * MySQL that other worktrees use too gets this worktree's own databases.
 */
async function prepareUnitTestDatabase(
    context: CliContext,
    mysql: MysqlTarget,
    clear: boolean,
): Promise<NodeJS.ProcessEnv> {
    if (mysql.mode === MysqlMode.PerRun) {
        return { DB_PORT: await startTestMysql(context, 'test', clear) };
    }

    const names = buildUnitTestDatabaseNames(context.instance);
    const label = mysql.mode === MysqlMode.Local ? 'local MySQL' : 'shared MySQL';
    await step(
        clear ? `Preparing fresh test databases on the ${label}` : `Preparing the ${label}`,
        async () => {
            // Also waits until MySQL answers, and copes with another worktree starting the shared
            // container at the same moment.
            await mysqlServiceFor(mysql).start(context, undefined);
            await runMysqlStatements(
                developmentMysqlServer(mysql),
                [
                    ...(clear
                        ? [names.main, names.statistics].map((name) => dropDatabaseStatement(name))
                        : []),
                    createDatabaseStatement(names.main),
                ],
                { verbosity: mysqlStatementVerbosity(context) },
            );
        },
    );
    await warnAboutMysqlSettings(mysql);

    return {
        ...sharedServerTestEnv(context, mysql),
        [testDatabaseVariable]: names.main,
        [testStatisticsDatabaseVariable]: names.statistics,
    };
}

/**
 * Get the MySQL of this e2e run ready and return the environment the Playwright process needs to
 * reach it: where to connect, which databases belong to this worktree, and whether they have to be
 * dropped first.
 */
async function prepareE2eDatabase(
    context: CliContext,
    mysql: MysqlTarget,
    clear: boolean,
): Promise<NodeJS.ProcessEnv> {
    const databasePrefix = {
        [playwrightDatabasePrefixVariable]: buildPlaywrightDatabasePrefix(context.instance),
    };

    if (mysql.mode === MysqlMode.PerRun) {
        return { ...databasePrefix, DB_PORT: await startTestMysql(context, 'e2e', clear) };
    }

    // The shared MySQL container is started with the other shared services. A local MySQL is not
    // ours to start, so check it before the build instead of failing halfway.
    if (mysql.mode === MysqlMode.Local) {
        if (!(await isPortListening(mysql.port))) {
            throw new Error(localMysqlNotRunningMessage(mysql));
        }
        console.log(`Using the MySQL already running on ${localhostPort(mysql.port)}.`);
        await warnAboutMysqlSettings(mysql);
    }

    return {
        ...databasePrefix,
        ...sharedServerTestEnv(context, mysql),
        // There is no data volume to drop here, so `--clear` drops the worker databases themselves.
        // The Playwright global setup does that: it knows which slots this run reserved, and a
        // database of a run in another worktree must survive.
        [playwrightClearDatabasesVariable]: clear ? 'true' : undefined,
    };
}

/** Where tests reach a MySQL that is shared with other worktrees, and with which credentials. */
function sharedServerTestEnv(
    context: CliContext,
    mysql: Exclude<MysqlTarget, { mode: MysqlMode.PerRun }>,
): NodeJS.ProcessEnv {
    const connection = mysqlConnection(mysql, buildPorts(context).mysql);
    return {
        DB_PORT: String(connection.port),
        [testDatabaseUserVariable]: connection.user,
        [testDatabasePasswordVariable]: connection.password,
    };
}

/** A MySQL on this machine keeps the settings it has: say so when they make the tests slower. */
async function warnAboutMysqlSettings(mysql: MysqlTarget): Promise<void> {
    if (mysql.mode !== MysqlMode.Local) {
        return;
    }
    const message = await mysqlSettingsWarning(mysql);
    if (message) {
        warning(message);
    }
}

function mysqlStatementVerbosity(context: CliContext): RunVerbosity {
    return context.verbosity === RunVerbosity.Output
        ? RunVerbosity.Command
        : (context.verbosity ?? RunVerbosity.Quiet);
}
