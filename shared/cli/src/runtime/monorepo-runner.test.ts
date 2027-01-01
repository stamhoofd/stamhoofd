import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CliContext } from '../context/create-context.js';
import { run, RunVerbosity } from './command-runner.js';
import {
    buildAll,
    buildShared,
    coverageTestPackages,
    lint,
    migrate,
    runUnitTests,
    sharedBuildReadyCommand,
    sharedBuildWatchCommand,
    testE2e,
    typecheck,
    unitTestPackages,
} from './monorepo-runner.js';
import { isPortListening } from './port-probe.js';
import { CaddyService } from '../services/definitions/caddy-service.js';
import { MysqlMode } from '../config/mysql-mode.js';
import type { MysqlTarget } from '../config/mysql-mode.js';
import { mysqlServiceFor } from '../services/registry.js';
import { startSharedServices } from '../services/shared-services.js';
import { runMysqlStatements } from './mysql-client.js';
import { mysqlSettingsWarning, removeLeftoverBinaryLogs } from './mysql-settings.js';
import { warning } from './ux.js';
import * as docker from '../services/docker.js';

vi.mock('./command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./command-runner.js')>()),
    run: vi.fn(),
}));
vi.mock('./port-probe.js', () => ({ isPortListening: vi.fn() }));
vi.mock('../services/shared-services.js', () => ({ startSharedServices: vi.fn() }));
vi.mock('../services/definitions/caddy-service.js', () => ({ CaddyService: { reload: vi.fn() } }));
vi.mock('../services/registry.js', () => ({ mysqlServiceFor: vi.fn() }));
vi.mock('./mysql-client.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./mysql-client.js')>()),
    runMysqlStatements: vi.fn(),
}));
vi.mock('./mysql-settings.js', () => ({
    mysqlSettingsWarning: vi.fn(),
    removeLeftoverBinaryLogs: vi.fn(),
}));
vi.mock('../services/docker.js', () => ({
    containerIsRunning: vi.fn(),
    createVolume: vi.fn(),
    removeContainer: vi.fn(),
    removeVolume: vi.fn(),
    run: vi.fn(),
    waitForMysql: vi.fn(),
}));
vi.mock('./ux.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./ux.js')>()),
    warning: vi.fn(),
}));

const localMysql: MysqlTarget = {
    mode: MysqlMode.Local,
    port: 3310,
    user: 'tests',
    password: '',
};

const context: CliContext = {
    rootDir: '/repo',
    generatedDir: '/repo/.development/cli/generated',
    env: 'stamhoofd',
    workspace: 'default',
    verbose: true,
    instance: { name: 'stamhoofd', prefix: '', primary: true, portOffset: 0 },
};

describe('shared build orchestration', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it.each([0, 1200, 5000])(
        'assigns the browser test server an instance port for offset %i',
        async (portOffset) => {
            await runUnitTests(
                { ...context, instance: { ...context.instance, portOffset } },
                {
                    packages: unitTestPackages.filter((pkg) => pkg.name === 'components'),
                    skipBuild: true,
                },
            );

            expect(run).toHaveBeenCalledWith(
                'pnpm',
                expect.any(Array),
                expect.objectContaining({
                    env: expect.objectContaining({
                        STAMHOOFD_BROWSER_TEST_PORT: String(53315 + portOffset),
                    }),
                }),
            );
        },
    );

    it('uses the canonical shared build command once', async () => {
        await buildShared(context);

        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            ['run', 'build:shared'],
            expect.objectContaining({
                cwd: '/repo',
                verbosity: RunVerbosity.Output,
                output: 'always',
            }),
        );
    });

    it.each([undefined, '3/4'])(
        'passes shard %s to Playwright without changing its reserved worker count',
        async (shard) => {
            vi.mocked(isPortListening).mockResolvedValue(true);

            await testE2e(context, {
                ci: true,
                clear: false,
                ui: false,
                skipBuild: true,
                mysql: localMysql,
                workers: 2,
                shard,
            });

            expect(run).toHaveBeenCalledExactlyOnceWith(
                'pnpm',
                [
                    '--dir',
                    'tests/playwright',
                    'run',
                    'test',
                    '--workers',
                    '2',
                    ...(shard === undefined ? [] : ['--shard', shard]),
                ],
                expect.objectContaining({
                    env: expect.objectContaining({ PLAYWRIGHT_WORKER_COUNT: '2', CI: 'true' }),
                }),
            );
            expect(CaddyService.reload).toHaveBeenCalledWith(context);
        },
    );

    it.each([false, true])(
        'only enables migration diagnostics when verbose is %s',
        async (verbose) => {
            vi.mocked(isPortListening).mockResolvedValue(true);

            await testE2e(
                { ...context, verbose },
                { ci: false, clear: false, ui: false, skipBuild: true, mysql: localMysql },
            );

            expect(run).toHaveBeenCalledWith(
                'pnpm',
                expect.any(Array),
                expect.objectContaining({
                    env: expect.objectContaining({ PLAYWRIGHT_VERBOSE: verbose ? '1' : undefined }),
                    verbosity: verbose ? RunVerbosity.Output : RunVerbosity.Command,
                }),
            );
        },
    );

    it.each([RunVerbosity.Command, RunVerbosity.Quiet])(
        'propagates captured migration failures in reduced-output mode %s',
        async (verbosity) => {
            vi.mocked(isPortListening).mockResolvedValue(true);
            vi.mocked(run).mockRejectedValueOnce(
                new Error('[Migration] Running broken.sql\nInvalid SQL'),
            );

            await expect(
                testE2e(
                    { ...context, verbose: false, verbosity },
                    { ci: false, clear: false, ui: false, skipBuild: true, mysql: localMysql },
                ),
            ).rejects.toThrow('[Migration] Running broken.sql\nInvalid SQL');

            expect(CaddyService.reload).toHaveBeenCalledWith(
                expect.objectContaining({ verbosity }),
            );
        },
    );

    it('propagates a failed shared build', async () => {
        vi.mocked(run).mockRejectedValueOnce(new Error('Compilation failed'));

        await expect(buildShared(context)).rejects.toThrow('Compilation failed');
    });

    it('builds app packages with explicit Turbo filters and the selected environment', async () => {
        await buildAll(context);

        expect(run).toHaveBeenNthCalledWith(
            1,
            'pnpm',
            ['run', 'build:shared'],
            expect.objectContaining({ cwd: '/repo', verbosity: RunVerbosity.Output }),
        );
        expect(run).toHaveBeenNthCalledWith(
            2,
            'pnpm',
            [
                'exec',
                'turbo',
                'run',
                'build',
                '--env-mode=loose',
                '--filter=@stamhoofd/backend',
                '--filter=@stamhoofd/backend-renderer',
                '--filter=@stamhoofd/backend-reservations',
                '--filter=@stamhoofd/backend-statistics-syncer',
                '--filter=@stamhoofd/web-app',
                '--filter=@stamhoofd/webshop',
            ],
            expect.objectContaining({
                cwd: '/repo',
                env: { STAMHOOFD_ENV: 'stamhoofd' },
                verbosity: RunVerbosity.Output,
            }),
        );
    });

    it('uses the canonical migration command and propagates failures', async () => {
        vi.mocked(run).mockRejectedValueOnce(new Error('Migration failed'));

        await expect(migrate(context)).rejects.toThrow('Migration failed');
        expect(run).toHaveBeenCalledExactlyOnceWith('pnpm', ['run', 'migrate'], {
            cwd: '/repo',
            env: expect.objectContaining({ STAMHOOFD_ENV: 'stamhoofd' }),
            verbosity: RunVerbosity.Output,
        });
    });

    it('runs the coverage inventory through Vitest coverage without Nx environment', async () => {
        expect(coverageTestPackages.map((pkg) => pkg.name)).toEqual([
            'i18n-uuid',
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
        ]);

        await runUnitTests(context, {
            packages: [{ name: 'utility', path: 'shared/utility', needsDatabase: false }],
            skipBuild: true,
            coverage: true,
        });

        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.arrayContaining(['exec', 'vitest', 'run', '--coverage', '--reporter=default']),
            expect.objectContaining({
                cwd: '/repo/shared/utility',
                env: expect.objectContaining({
                    CI: undefined,
                    DB_PORT: undefined,
                    STAM_TEST_SOCKET: expect.any(String),
                }),
                verbosity: RunVerbosity.Output,
            }),
        );
    });

    it('approves new snapshots without using a file filter as the value of the flag', async () => {
        await runUnitTests(context, {
            packages: [{ name: 'utility', path: 'shared/utility', needsDatabase: false }],
            skipBuild: true,
            update: true,
            fileFilters: ['seatingPlan'],
        });

        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.arrayContaining(['exec', 'vitest', 'run', '--update=all', 'seatingPlan']),
            expect.objectContaining({ cwd: '/repo/shared/utility' }),
        );
    });

    it('forwards unit sharding', async () => {
        await runUnitTests(context, {
            packages: [{ name: 'utility', path: 'shared/utility', needsDatabase: false }],
            skipBuild: true,
            shard: '2/2',
        });

        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.arrayContaining(['exec', 'vitest', 'run', '--shard', '2/2']),
            expect.objectContaining({ cwd: '/repo/shared/utility' }),
        );
    });

    it('forwards JSON reporting while retaining console output', async () => {
        await runUnitTests(context, {
            packages: [{ name: 'utility', path: 'shared/utility', needsDatabase: false }],
            skipBuild: true,
            jsonReport: '/reports/api.json',
        });

        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.arrayContaining([
                'exec',
                'vitest',
                'run',
                '--reporter=default',
                '--reporter=json',
                '--outputFile=/reports/api.json',
            ]),
            expect.objectContaining({ cwd: '/repo/shared/utility' }),
        );
    });

    it('rejects a shared JSON report path for multiple packages before building or starting services', async () => {
        await expect(
            runUnitTests(context, {
                packages: [
                    { name: 'utility', path: 'shared/utility', needsDatabase: false },
                    { name: 'queues', path: 'backend/shared/queues', needsDatabase: false },
                ],
                jsonReport: '/reports/api.json',
            }),
        ).rejects.toThrow('--json-report requires a single package');

        expect(run).not.toHaveBeenCalled();
    });

    it('runs unit tests without typechecking', async () => {
        const pkg = unitTestPackages.find((pkg) => pkg.name === 'structures')!;
        await runUnitTests(context, { packages: [pkg], skipBuild: true });
        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.arrayContaining(['exec', 'vitest', 'run']),
            expect.anything(),
        );
    });

    it('keeps normal test output failure-only while retaining structured progress and JSON reports', async () => {
        await runUnitTests(
            { ...context, verbose: false },
            {
                packages: [{ name: 'utility', path: 'shared/utility', needsDatabase: false }],
                skipBuild: true,
                jsonReport: '/reports/utility.json',
            },
        );
        const [, args, options] = vi.mocked(run).mock.calls[0];
        expect(args).toEqual(
            expect.arrayContaining([
                '--silent=passed-only',
                '--reporter=dot',
                '--reporter=json',
                '--outputFile=/reports/utility.json',
            ]),
        );
        expect(args.some((arg) => arg.includes('vitest-progress-reporter.js'))).toBe(true);
        expect(args).not.toContain('--reporter=default');
        expect(options).toMatchObject({
            verbosity: RunVerbosity.Command,
            output: 'on-failure',
            env: { STAM_TEST_SOCKET: expect.any(String) },
        });
    });

    it.each([
        ['lint', lint],
        ['typecheck', typecheck],
    ] as const)('uses the root %s command and propagates failures', async (script, check) => {
        vi.mocked(run).mockRejectedValueOnce(new Error('Check failed'));

        await expect(check(context)).rejects.toThrow('Check failed');
        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            ['run', script],
            expect.objectContaining({ cwd: '/repo', verbosity: RunVerbosity.Output }),
        );
    });

    it.each([
        ['lint', lint, ['run']],
        // The root typecheck script leaves out the frontend packages, because it checks them at once
        ['typecheck', typecheck, ['exec', 'turbo', 'run']],
    ] as const)(
        'forwards %s selectors to Turbo without changing check prerequisites',
        async (script, check, command) => {
            await check(context, ['@stamhoofd/mobile', './backend/shared/*']);

            expect(run).toHaveBeenCalledExactlyOnceWith(
                'pnpm',
                [...command, script, '--filter=@stamhoofd/mobile', '--filter=./backend/shared/*'],
                expect.objectContaining({ cwd: '/repo', verbosity: RunVerbosity.Output }),
            );
        },
    );

    it('replaces the nodemon shell with the shared build', () => {
        expect(sharedBuildWatchCommand()).toContain("--exec 'exec node ");
    });

    it('only publishes readiness after a successful build and keeps watching after errors', () => {
        const readyFile = sharedBuildReadyCommand().split(' ')[1];
        const watch = sharedBuildWatchCommand();

        expect(watch).toContain(`rm -f ${readyFile}`);
        expect(watch).toContain(
            `--exec 'exec node packages/node/dev-tools/dist/shared-build.js ${readyFile}'`,
        );
        expect(watch).toContain('--signal SIGTERM');
        expect(watch).toContain('--watch shared --watch backend/shared');
        expect(watch).toContain(
            '--watch packages/common --watch packages/node --watch packages/browser',
        );
        expect(watch).toContain('--watch turbo.jsonc');
        expect(watch).toContain("--ignore './shared/*/dist/' --ignore './backend/shared/*/dist/'");
        expect(watch).toContain(
            "--ignore './packages/*/*/dist/' --ignore './packages/*/*/dist-types/'",
        );
    });
});

describe('test databases on a MySQL shared with other worktrees', () => {
    const databasePackage = unitTestPackages.find((pkg) => pkg.name === 'database')!;
    const secondary: CliContext = {
        ...context,
        instance: { name: 'stamhoofd-feature', prefix: 'feature', primary: false, portOffset: 100 },
    };
    const start = vi.fn();

    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(mysqlServiceFor).mockReturnValue({ start } as never);
    });

    it('gives the unit tests of a worktree their own databases on the shared container', async () => {
        await runUnitTests(secondary, {
            packages: [databasePackage],
            skipBuild: true,
            mysql: { mode: MysqlMode.Shared },
        });

        expect(mysqlServiceFor).toHaveBeenCalledWith({ mode: MysqlMode.Shared });
        expect(start).toHaveBeenCalled();
        expect(runMysqlStatements).toHaveBeenCalledExactlyOnceWith(
            { kind: 'container', container: 'stamhoofd-mysql' },
            [
                'CREATE DATABASE IF NOT EXISTS `stamhoofd-tests-stamhoofd-feature` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;',
            ],
            expect.anything(),
        );
        // Started (which waits until MySQL answers) before the statements run.
        expect(start.mock.invocationCallOrder[0]).toBeLessThan(
            vi.mocked(runMysqlStatements).mock.invocationCallOrder[0],
        );
        // Only the test run itself: the shared container is not removed afterwards.
        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.arrayContaining(['exec', 'vitest', 'run']),
            expect.objectContaining({
                env: expect.objectContaining({
                    DB_PORT: '3307',
                    STAMHOOFD_TEST_DB_DATABASE: 'stamhoofd-tests-stamhoofd-feature',
                    STAMHOOFD_TEST_STATISTICS_DB_DATABASE: 'statistics-tests-stamhoofd-feature',
                }),
            }),
        );
    });

    it('drops the databases of this worktree on a local MySQL with --clear', async () => {
        await runUnitTests(context, {
            packages: [databasePackage],
            skipBuild: true,
            clear: true,
            mysql: localMysql,
        });

        expect(runMysqlStatements).toHaveBeenCalledExactlyOnceWith(
            { kind: 'host', port: 3310, user: 'tests', password: '' },
            [
                'DROP DATABASE IF EXISTS `stamhoofd-tests`;',
                'DROP DATABASE IF EXISTS `statistics-tests`;',
                'CREATE DATABASE IF NOT EXISTS `stamhoofd-tests` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;',
            ],
            expect.anything(),
        );
        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.any(Array),
            expect.objectContaining({
                env: expect.objectContaining({
                    DB_PORT: '3310',
                    STAMHOOFD_TEST_DB_DATABASE: 'stamhoofd-tests',
                    STAMHOOFD_TEST_DB_USER: 'tests',
                    STAMHOOFD_TEST_DB_PASS: '',
                }),
            }),
        );
    });

    it('runs the e2e tests against the shared container', async () => {
        await testE2e(secondary, {
            ci: false,
            clear: true,
            ui: false,
            skipBuild: true,
            mysql: { mode: MysqlMode.Shared },
        });

        expect(startSharedServices).toHaveBeenCalledWith(secondary, {
            mysql: { mode: MysqlMode.Shared },
        });
        expect(run).toHaveBeenCalledExactlyOnceWith(
            'pnpm',
            expect.any(Array),
            expect.objectContaining({
                env: expect.objectContaining({
                    DB_PORT: '3307',
                    PLAYWRIGHT_DB_PREFIX: 'stamhoofd-playwright-stamhoofd-feature',
                    PLAYWRIGHT_CLEAR_DATABASES: 'true',
                }),
            }),
        );
    });

    it('warns, without failing, when the local MySQL still has binary logging on', async () => {
        vi.mocked(mysqlSettingsWarning).mockResolvedValue(
            'The local MySQL on 127.0.0.1:3310: binary logging is on.',
        );

        await runUnitTests(context, {
            packages: [databasePackage],
            skipBuild: true,
            mysql: localMysql,
        });

        expect(mysqlSettingsWarning).toHaveBeenCalledWith(localMysql);
        expect(warning).toHaveBeenCalledWith(
            'The local MySQL on 127.0.0.1:3310: binary logging is on.',
        );
        expect(run).toHaveBeenCalledWith('pnpm', expect.any(Array), expect.anything());
    });

    it('does not check the settings of the shared container before a test run', async () => {
        await runUnitTests(secondary, {
            packages: [databasePackage],
            skipBuild: true,
            mysql: { mode: MysqlMode.Shared },
        });

        expect(mysqlSettingsWarning).not.toHaveBeenCalled();
    });

    it('stops before building when the local MySQL does not answer', async () => {
        vi.mocked(isPortListening).mockResolvedValue(false);

        await expect(
            testE2e(context, { ci: false, clear: false, ui: false, mysql: localMysql }),
        ).rejects.toThrow('No MySQL is listening on 127.0.0.1:3310');

        expect(run).not.toHaveBeenCalled();
        expect(startSharedServices).not.toHaveBeenCalled();
    });
});

describe('the per-run test MySQL', () => {
    const databasePackage = unitTestPackages.find((pkg) => pkg.name === 'database')!;

    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(docker.run).mockResolvedValue({
            stdout: '127.0.0.1:55001\n',
            stderr: '',
            status: 0,
        } as never);
    });

    it('deletes the binary logs an older container left in its volume', async () => {
        vi.mocked(docker.containerIsRunning).mockResolvedValue(false);

        await runUnitTests(context, {
            packages: [databasePackage],
            skipBuild: true,
            mysql: { mode: MysqlMode.PerRun },
        });

        expect(removeLeftoverBinaryLogs).toHaveBeenCalledExactlyOnceWith('stamhoofd-test-mysql');
        expect(vi.mocked(docker.waitForMysql).mock.invocationCallOrder[0]).toBeLessThan(
            vi.mocked(removeLeftoverBinaryLogs).mock.invocationCallOrder[0],
        );
        expect(run).toHaveBeenCalledWith(
            'pnpm',
            expect.arrayContaining(['exec', 'vitest', 'run']),
            expect.objectContaining({ env: expect.objectContaining({ DB_PORT: '55001' }) }),
        );
    });

    it('does not look again in a container that was already running', async () => {
        vi.mocked(docker.containerIsRunning).mockResolvedValue(true);

        await runUnitTests(context, {
            packages: [databasePackage],
            skipBuild: true,
            mysql: { mode: MysqlMode.PerRun },
        });

        expect(removeLeftoverBinaryLogs).not.toHaveBeenCalled();
    });
});
