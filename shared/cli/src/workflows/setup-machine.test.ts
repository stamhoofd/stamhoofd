import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { run, RunVerbosity } from '../runtime/command-runner.js';
import { execSudo } from '../runtime/process.js';
import { confirm } from '../runtime/ux.js';
import { corednsService } from '../services/definitions/coredns-service.js';
import { restartSharedServicesInteractive } from '../services/shared-services.js';
import * as docker from '../services/docker.js';
import type { CheckResult, SetupReport } from './setup-machine.js';
import {
    checkSetup,
    checkSetupWithTable,
    getRecommendedSetupFixes,
    isSetupReady,
    printSetupReport,
    runSetup,
    SetupAutomaticFixKey,
    setupCaddy,
    setupDns,
    setupPrivilegedPortRedirects,
} from './setup-machine.js';
import { checkNodeVersion, setupNodeVersion } from './setup-node.js';
import { checkPackageManager, setupPackageManager } from './setup-package-manager.js';
import { runServices } from './start-services.js';
import { checkVcs, setupVcs } from './setup-vcs.js';
import { checkShellShortcut } from './setup-shell.js';
import { setupMysql } from './setup-mysql.js';
import { checkMysqlSettings } from '../runtime/mysql-settings.js';
import { getOptionalDevopsSetupChecks } from '../runtime/devops-plugin.js';

const dnsResolver = vi.hoisted(() => ({
    resolve4: vi.fn(),
    setServers: vi.fn(),
}));

vi.mock('../runtime/process.js', () => ({
    execSudo: vi.fn(async () => ({ code: 0, stdout: '', stderr: '', signal: null })),
}));

vi.mock('node:dns/promises', () => ({
    default: {
        lookup: vi.fn(),
        Resolver: vi.fn(function () {
            return dnsResolver;
        }),
    },
}));

vi.mock('../runtime/command-runner.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runtime/command-runner.js')>()),
    run: vi.fn(),
}));

vi.mock('../services/definitions/coredns-service.js', () => ({
    corednsService: { status: vi.fn() },
}));

vi.mock('../services/docker.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../services/docker.js')>()),
    getContainerRuntime: vi.fn(),
    containerIsRunning: vi.fn(),
}));

vi.mock('../runtime/ux.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runtime/ux.js')>()),
    confirm: vi.fn(),
}));

vi.mock('./setup-node.js', () => ({
    checkNodeVersion: vi.fn(),
    setupNodeVersion: vi.fn(),
}));

vi.mock('./setup-package-manager.js', () => ({
    checkPackageManager: vi.fn(),
    setupPackageManager: vi.fn(),
}));

vi.mock('./start-services.js', () => ({
    runServices: vi.fn(),
}));
vi.mock('../services/shared-services.js', () => ({ restartSharedServicesInteractive: vi.fn() }));

vi.mock('./setup-vcs.js', () => ({ checkVcs: vi.fn(), setupVcs: vi.fn() }));
vi.mock('./setup-shell.js', () => ({ checkShellShortcut: vi.fn() }));
vi.mock('./setup-mysql.js', () => ({ setupMysql: vi.fn() }));
vi.mock('../runtime/mysql-settings.js', () => ({
    checkMysqlSettings: vi.fn(async () => ({ ok: true, details: 'MySQL ok' })),
}));
vi.mock('../runtime/devops-plugin.js', () => ({
    getOptionalDevopsSetupChecks: vi.fn(async () => []),
}));

describe('setup machine workflow', () => {
    const platform = process.platform;

    it('uses shared sudo prompt handling for privileged repairs', async () => {
        setPlatform('linux');
        mockSetupCommands({});
        vi.spyOn(fs, 'writeFile').mockResolvedValue(undefined);
        vi.spyOn(fs, 'rm').mockResolvedValue(undefined);
        await setupDns({ yes: true, dryRun: false });
        expect(execSudo).toHaveBeenCalledWith(['systemctl', 'restart', 'systemd-resolved'], {
            label: false,
        });
        vi.mocked(run).mockResolvedValue({ status: 0, stdout: '', stderr: '' } as never);
        for (let index = 0; index < 4; index++)
            vi.mocked(run).mockResolvedValueOnce({ status: 1, stdout: '', stderr: '' } as never);
        await setupPrivilegedPortRedirects({ yes: true, dryRun: false });
        expect(execSudo).toHaveBeenCalledWith(expect.arrayContaining(['iptables', '-A']), {
            label: false,
        });
        expect(vi.mocked(execSudo).mock.calls).toHaveLength(7);
    });

    it('fails the port redirect task when successful sudo commands did not install the rules', async () => {
        setPlatform('linux');
        vi.mocked(run).mockResolvedValue({ status: 1, stdout: '', stderr: '' } as never);
        await expect(setupPrivilegedPortRedirects({ yes: true, dryRun: false })).rejects.toThrow(
            'Port redirect verification failed: sudo iptables -t nat -C PREROUTING',
        );
    });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getOptionalDevopsSetupChecks).mockResolvedValue([]);
        vi.mocked(checkVcs).mockResolvedValue([]);
        vi.mocked(checkShellShortcut).mockResolvedValue({
            ok: true,
            details: 'stam installed in /usr/local/bin',
        });
        setPlatform(platform);
        vi.mocked(docker.getContainerRuntime).mockResolvedValue(docker.ContainerRuntime.Docker);
        vi.mocked(checkNodeVersion).mockResolvedValue({
            ok: true,
            current: 'v22.22.3',
            expected: 'v22.22.3',
            details: 'v22.22.3 matches .nvmrc',
        });
        vi.mocked(checkPackageManager).mockResolvedValue({
            ok: true,
            current: '12.4.2',
            expected: '12.4.2',
            details: 'pnpm 12.4.2 matches package.json',
        });
        vi.mocked(docker.containerIsRunning).mockResolvedValue(false);
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: true,
            detail: '127.0.0.1:53',
        });
        dnsResolver.resolve4.mockResolvedValue(['127.0.0.1']);
        dnsResolver.setServers.mockImplementation(() => undefined);
    });

    it('recommends automatic fixes while prerequisites are available', () => {
        const report = setupReport({
            dns: missingAutomatic(SetupAutomaticFixKey.Dns, 'Configure local DNS'),
            cert: missingAutomatic(SetupAutomaticFixKey.Cert, 'Trust local HTTPS certificates'),
        });

        expect(getRecommendedSetupFixes(report)).toEqual([
            { key: SetupAutomaticFixKey.Dns, label: 'Configure local DNS' },
            { key: SetupAutomaticFixKey.Cert, label: 'Trust local HTTPS certificates' },
        ]);
    });

    it('offers to install the configured Node.js version before other setup fixes', async () => {
        vi.mocked(checkNodeVersion).mockResolvedValue({
            ok: false,
            current: 'v22.22.3',
            expected: 'v24.1.0',
            details: 'v22.22.3 is active, but .nvmrc requires v24.1.0',
        });
        vi.mocked(confirm).mockResolvedValue(true);
        setPlatform('linux');
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
        });

        await runSetup({ rootDir: '/repo', verbose: true } as any);

        expect(setupNodeVersion).toHaveBeenCalledWith('/repo');
    });

    it('passes --yes and --dry-run on to the MySQL mode question', async () => {
        vi.mocked(confirm).mockResolvedValue(false);
        setPlatform('linux');
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
        });

        await runSetup({ rootDir: '/repo', verbose: true } as any, { yes: true, dryRun: true });

        expect(setupMysql).toHaveBeenCalledWith({ yes: true, dryRun: true, onlyIfUnset: true });
    });

    it('reports MySQL settings as an optional check with the command that applies them', async () => {
        vi.mocked(checkMysqlSettings).mockResolvedValueOnce({
            ok: false,
            details: 'stamhoofd-mysql: binary logging is on',
            manualFix: 'pnpm stam services restart',
        });
        setPlatform('linux');
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.mysql).toEqual({
            ok: false,
            optional: true,
            details: 'stamhoofd-mysql: binary logging is on',
            remediation: {
                instructions: 'pnpm stam services restart',
                reason: 'Optional setup is managed separately.',
            },
        });
    });

    it('only recommends the Node.js fix when the active version is wrong', () => {
        const report = setupReport({
            node: missingAutomatic(SetupAutomaticFixKey.Node, 'Install Node.js v24.1.0'),
            dns: missingAutomatic(SetupAutomaticFixKey.Dns, 'Configure local DNS'),
        });

        expect(getRecommendedSetupFixes(report)).toEqual([
            { key: SetupAutomaticFixKey.Node, label: 'Install Node.js v24.1.0' },
        ]);
    });

    it('recommends pnpm repair when Node.js is ready and pnpm is missing', () => {
        const report = setupReport({
            pnpm: missingAutomatic(SetupAutomaticFixKey.Pnpm, 'Install pnpm 12.4.2 with Corepack'),
        });

        expect(getRecommendedSetupFixes(report)).toEqual([
            { key: SetupAutomaticFixKey.Pnpm, label: 'Install pnpm 12.4.2 with Corepack' },
        ]);
        expect(isSetupReady(report)).toBe(false);
    });

    it('keeps missing private repository configuration optional during full setup', async () => {
        vi.mocked(checkVcs).mockResolvedValue([
            {
                label: 'private remote',
                ok: false,
                details: 'Expected private repository',
                repairs: [
                    {
                        command: 'git',
                        args: [
                            'remote',
                            'add',
                            'private',
                            'git@github.com:stamhoofd/stamhoofd-private.git',
                        ],
                    },
                ],
            },
        ]);
        vi.mocked(confirm).mockResolvedValue(true);
        setPlatform('linux');
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);
        mockSetupCommands({ dns: 'Global: 127.0.0.1:1053\n', domains: 'Global: ~stamhoofd\n' });
        await runSetup({ rootDir: '/repo', verbose: false } as any);
        expect(setupVcs).not.toHaveBeenCalled();
        expect(confirm).not.toHaveBeenCalled();
        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);
        expect(report.vcs).toMatchObject({
            ok: false,
            optional: true,
            remediation: { action: SetupAutomaticFixKey.Vcs },
        });
        expect(isSetupReady(report)).toBe(true);
        expect(getRecommendedSetupFixes(report)).toEqual([]);
    });

    it('continues prioritizing Node.js repair over pnpm', () => {
        const report = setupReport({
            node: missingAutomatic(SetupAutomaticFixKey.Node, 'Install Node.js v24.1.0'),
            pnpm: missingAutomatic(SetupAutomaticFixKey.Pnpm, 'Install pnpm 12.4.2 with Corepack'),
        });

        expect(getRecommendedSetupFixes(report)).toEqual([
            { key: SetupAutomaticFixKey.Node, label: 'Install Node.js v24.1.0' },
        ]);
    });

    it('repairs pnpm and continues with later setup fixes', async () => {
        vi.mocked(checkPackageManager).mockResolvedValueOnce({
            ok: false,
            current: undefined,
            expected: '12.4.2',
            details: 'pnpm not found; expected 12.4.2',
        });
        vi.mocked(confirm).mockResolvedValue(true);
        setPlatform('linux');
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
        });

        await runSetup({
            rootDir: '/repo',
            generatedDir: '/repo/.development/cli/generated',
            verbose: true,
        } as any);

        expect(setupPackageManager).toHaveBeenCalledWith('/repo');
        expect(checkPackageManager).toHaveBeenCalledTimes(2);
        expect(confirm).toHaveBeenCalledOnce();
    });

    it('rechecks setup and offers to start services after configuring DNS', async () => {
        setPlatform('linux');
        const options = { dns: 'Global: 1.1.1.1\n', domains: 'Global:\n', query: '' };
        mockSetupCommands(options);
        vi.mocked(execSudo).mockImplementation(async (args) => {
            if (args[0] === 'systemctl') {
                options.dns = 'Global: 127.0.0.1:1053\n';
                options.domains = 'Global: ~stamhoofd\n';
            }
            return { code: 0, stdout: '', stderr: '', signal: null };
        });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: false,
            detail: '127.0.0.1:1053',
        });
        vi.mocked(runServices).mockImplementation(async () => {
            options.query = 'dashboard.stamhoofd: 127.0.0.1\n';
        });
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);
        vi.mocked(confirm).mockResolvedValue(true);

        await runSetup({ rootDir: '/repo', verbose: false } as any);

        expect(runServices).toHaveBeenCalledOnce();
        expect(confirm).toHaveBeenCalledTimes(2);
    });

    it('stops retrying a fix when its check remains missing', async () => {
        setPlatform('linux');
        mockSetupCommands({ dns: 'Global: 1.1.1.1\n', domains: 'Global:\n' });
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);
        vi.mocked(confirm).mockResolvedValue(true);

        await runSetup({ rootDir: '/repo', verbose: false } as any);

        expect(confirm).toHaveBeenCalledOnce();
        expect(runServices).not.toHaveBeenCalled();
    });

    it.each([true, false])(
        'offers Linux DNS repair and respects confirmation (%s)',
        async (approved) => {
            setPlatform('linux');
            const options = {
                dns: 'Global: 127.0.0.1:1053\n',
                domains: 'Global: ~stamhoofd\n',
                query: '',
            };
            mockSetupCommands(options);
            vi.spyOn(fs, 'access').mockResolvedValue(undefined);
            vi.mocked(confirm).mockResolvedValue(approved);
            vi.mocked(execSudo).mockImplementation(async (args) => {
                if (args[0] === 'systemctl') options.query = 'dashboard.stamhoofd: 127.0.0.1\n';
                return { code: 0, stdout: '', stderr: '', signal: null };
            });

            await runSetup({ rootDir: '/repo', verbosity: RunVerbosity.Quiet } as any);

            expect(confirm).toHaveBeenCalledWith('Run recommended fixes now?', { default: true });
            expect(execSudo).toHaveBeenCalledTimes(approved ? 3 : 0);
            expect(checkPackageManager).toHaveBeenCalledTimes(approved ? 2 : 1);
        },
    );

    it('rechecks macOS DNS after restarting unhealthy shared services', async () => {
        setPlatform('darwin');
        mockSetupCommands({ resolver: 'nameserver 127.0.0.1\n' });
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);
        dnsResolver.resolve4.mockResolvedValue([]);
        vi.mocked(confirm).mockResolvedValue(true);
        vi.mocked(restartSharedServicesInteractive).mockImplementation(async () => {
            dnsResolver.resolve4.mockResolvedValue(['127.0.0.1']);
        });

        await runSetup({ rootDir: '/repo', verbosity: RunVerbosity.Quiet } as any);

        expect(restartSharedServicesInteractive).toHaveBeenCalledOnce();
        expect(checkPackageManager).toHaveBeenCalledTimes(2);
        expect(confirm).toHaveBeenCalledOnce();
    });

    it('offers a service restart when Caddy container ports are unreachable', async () => {
        setPlatform('linux');
        mockSetupCommands({ dns: 'Global: 127.0.0.1:1053\n', domains: 'Global: ~stamhoofd\n' });
        vi.mocked(docker.containerIsRunning).mockResolvedValue(true);
        const socket = Object.assign(new EventEmitter(), { destroy: vi.fn(), setTimeout: vi.fn() });
        const connect = vi.spyOn(net, 'createConnection').mockImplementation(() => {
            queueMicrotask(() => socket.emit('error', new Error('Connection refused')));
            return socket as unknown as net.Socket;
        });
        try {
            const report = await checkSetup({
                rootDir: '/repo',
                verbosity: RunVerbosity.Quiet,
            } as any);
            expect(getRecommendedSetupFixes(report)).toContainEqual({
                key: SetupAutomaticFixKey.RestartServices,
                label: 'Restart shared services',
            });
        } finally {
            connect.mockRestore();
        }
    });

    it('only recommends a shared repair once when multiple checks need it', () => {
        const report = setupReport({
            privilegedPorts: missingAutomatic(
                SetupAutomaticFixKey.RestartServices,
                'Restart shared services',
            ),
            dns: missingAutomatic(SetupAutomaticFixKey.RestartServices, 'Restart shared services'),
        });
        expect(getRecommendedSetupFixes(report)).toEqual([
            { key: SetupAutomaticFixKey.RestartServices, label: 'Restart shared services' },
        ]);
    });

    it('does not recommend automatic fixes after a missing manual prerequisite', () => {
        const report = setupReport({
            caddy: missingManual('caddy not found'),
            dns: missingAutomatic(SetupAutomaticFixKey.Dns, 'Configure local DNS'),
            cert: missingAutomatic(SetupAutomaticFixKey.Cert, 'Trust local HTTPS certificates'),
        });

        expect(getRecommendedSetupFixes(report)).toEqual([]);
    });

    it('keeps earlier automatic fixes but stops at the first manual blocker', () => {
        const report = setupReport({
            dns: missingAutomatic(SetupAutomaticFixKey.Dns, 'Configure local DNS'),
            cert: missingManual('Caddy local CA not found'),
        });

        expect(getRecommendedSetupFixes(report)).toEqual([
            { key: SetupAutomaticFixKey.Dns, label: 'Configure local DNS' },
        ]);
    });

    it('reports ready only when all setup checks are ok', () => {
        expect(isSetupReady(setupReport({}))).toBe(true);
        expect(isSetupReady(setupReport({ docker: missingManual('docker missing') }))).toBe(false);
    });

    it('ignores optional failures for readiness and automatic fix recommendations', () => {
        const report = setupReport({
            docker: { ...missingManual('docker missing'), optional: true },
            dns: {
                ...missingAutomatic(SetupAutomaticFixKey.Dns, 'Configure local DNS'),
                optional: true,
            },
            shell: { ...missingManual('stam not installed'), optional: true },
        });
        expect(isSetupReady(report)).toBe(true);
        expect(getRecommendedSetupFixes(report)).toEqual([]);
        report.cert = missingAutomatic(SetupAutomaticFixKey.Cert, 'Trust local HTTPS certificates');
        expect(isSetupReady(report)).toBe(false);
        expect(getRecommendedSetupFixes(report)).toEqual([
            { key: SetupAutomaticFixKey.Cert, label: 'Trust local HTTPS certificates' },
        ]);
    });

    it('reports ready without prompting when only the optional shortcut is missing', async () => {
        setPlatform('linux');
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);
        mockSetupCommands({ dns: 'Global: 127.0.0.1:1053\n', domains: 'Global: ~stamhoofd\n' });
        vi.mocked(checkShellShortcut).mockResolvedValue({
            ok: false,
            details: 'stam not installed in /usr/local/bin',
        });
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        try {
            await runSetup({ rootDir: '/repo', verbosity: RunVerbosity.Quiet } as any);
            expect(confirm).not.toHaveBeenCalled();
            expect(log.mock.calls.flat().join('\n')).toContain('Setup looks ready.');
        } finally {
            log.mockRestore();
        }
    });

    it.each([
        ['static', false],
        ['static', true],
        ['live', false],
        ['live', true],
    ] as const)(
        'groups optional checks in the %s report (DevOps: %s)',
        async (mode, devopsAvailable) => {
            setPlatform('linux');
            mockSetupCommands({ dns: 'Global: 127.0.0.1:1053\n', domains: 'Global: ~stamhoofd\n' });
            vi.mocked(checkShellShortcut).mockResolvedValue({
                ok: false,
                details: 'stam not installed in /usr/local/bin',
            });
            if (devopsAvailable)
                vi.mocked(getOptionalDevopsSetupChecks).mockResolvedValue([
                    {
                        label: 'OpenTofu',
                        check: async () => ({
                            ok: false,
                            details: 'not installed',
                            manualFix: 'Install OpenTofu 1.11.5',
                        }),
                    },
                ]);
            const log = vi.spyOn(console, 'log').mockImplementation(() => {});
            try {
                const context = { rootDir: '/repo', verbosity: RunVerbosity.Quiet } as any;
                const report =
                    mode === 'static'
                        ? await checkSetup(context)
                        : await checkSetupWithTable(context, { live: false });
                if (mode === 'static') {
                    printSetupReport(report);
                }
                expect(report.shell).toMatchObject({
                    ok: false,
                    optional: true,
                    details: 'stam not installed in /usr/local/bin',
                    remediation: { instructions: 'pnpm stam setup shortcut' },
                });
                expect(report.npm).toMatchObject({
                    ok: false,
                    optional: true,
                    remediation: { instructions: expect.stringContaining('pnpm install') },
                });
                const output = log.mock.calls.flat().join('\n');
                expect(output.indexOf('Optional')).toBeGreaterThan(
                    output.indexOf('Caddy local CA'),
                );
                expect(output.indexOf('Binary shortcut')).toBeGreaterThan(
                    output.indexOf('Optional'),
                );
                expect(output).toContain('pnpm stam setup shortcut');
                if (devopsAvailable) {
                    expect(output.indexOf('DevOps')).toBeGreaterThan(
                        output.indexOf('Binary shortcut'),
                    );
                    expect(output.indexOf('OpenTofu')).toBeGreaterThan(output.indexOf('DevOps'));
                    expect(output).toContain('Install OpenTofu 1.11.5');
                    expect(report.devops?.[0].result.optional).toBe(true);
                } else expect(output).not.toContain('DevOps');
                expect(isSetupReady(report)).toBe(isSetupReady({ ...report, devops: [] }));
                expect(getRecommendedSetupFixes(report)).toEqual(
                    getRecommendedSetupFixes({ ...report, devops: [] }),
                );
            } finally {
                log.mockRestore();
            }
        },
    );

    it('recommends DNS setup when local DNS is not configured', async () => {
        mockSetupCommands({
            dns: 'Global: 1.1.1.1\n',
            domains: 'Global:\n',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.dns).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.Dns },
        });
        expect(corednsService.status).not.toHaveBeenCalled();
    });

    it('uses the setup command verbosity for checks', async () => {
        setPlatform('linux');
        mockSetupCommands({ dns: 'Global: 1.1.1.1\n', domains: 'Global:\n' });
        vi.mocked(confirm).mockResolvedValue(false);

        await runSetup({ rootDir: '/repo', verbosity: RunVerbosity.Output } as any);

        expect(docker.getContainerRuntime).toHaveBeenCalledWith(RunVerbosity.Output);
        expect(docker.containerIsRunning).toHaveBeenCalledWith(
            expect.any(String),
            RunVerbosity.Output,
        );
        expect(checkPackageManager).toHaveBeenCalledWith('/repo', RunVerbosity.Output);
        expect(run).toHaveBeenCalledWith('caddy', ['version'], {
            capture: true,
            allowFailure: true,
            verbosity: RunVerbosity.Output,
        });
        expect(run).toHaveBeenCalledWith('resolvectl', ['dns'], {
            capture: true,
            allowFailure: true,
            verbosity: RunVerbosity.Output,
        });
        expect(run).toHaveBeenCalledWith('resolvectl', ['domain'], {
            capture: true,
            allowFailure: true,
            verbosity: RunVerbosity.Output,
        });
        expect(run).toHaveBeenCalledWith('sudo', expect.arrayContaining(['iptables', '-C']), {
            capture: true,
            allowFailure: true,
            verbosity: RunVerbosity.Output,
            processGroup: false,
        });
    });

    it('uses the setup command verbosity for DNS and certificate verification', async () => {
        setPlatform('darwin');
        mockSetupCommands({ resolver: 'nameserver 127.0.0.1\n' });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: false,
            detail: '',
        });
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);

        await checkSetup({ rootDir: '/repo', verbosity: RunVerbosity.Output } as any);

        expect(run).toHaveBeenCalledWith(
            'security',
            ['verify-cert', '-c', expect.any(String), '-p', 'ssl', '-l', '-L', '-q'],
            { capture: true, allowFailure: true, verbosity: RunVerbosity.Output },
        );
    });

    it('uses the setup command verbosity for DNS resolution', async () => {
        setPlatform('linux');
        mockSetupCommands({ dns: 'Global: 127.0.0.1:1053\n', domains: 'Global: ~stamhoofd\n' });

        await checkSetup({ rootDir: '/repo', verbosity: RunVerbosity.Output } as any);

        expect(run).toHaveBeenCalledWith('resolvectl', ['query', 'dashboard.stamhoofd'], {
            capture: true,
            allowFailure: true,
            verbosity: RunVerbosity.Output,
        });
    });

    it('recommends starting all shared services when DNS is configured but CoreDNS is stopped', async () => {
        setPlatform('linux');
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
            query: '',
        });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: false,
            detail: '127.0.0.1:1053',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.dns).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.Services },
        });
    });

    it('recommends DNS setup when DNS is configured and CoreDNS is running but resolution still fails', async () => {
        setPlatform('linux');
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
            query: '',
        });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: true,
            detail: '127.0.0.1:1053',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.dns).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.Dns },
        });
        expect(getRecommendedSetupFixes(report)).toContainEqual({
            key: SetupAutomaticFixKey.Dns,
            label: 'Configure local DNS',
        });
    });

    it('asks to run recommended fixes with yes as the default', async () => {
        const messages: string[] = [];
        const original = console.log;
        console.log = (message?: unknown) => {
            messages.push(typeof message === 'string' ? message : '');
        };
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
            query: '',
        });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: false,
            detail: '127.0.0.1:1053',
        });
        vi.mocked(confirm).mockResolvedValue(false);

        try {
            await runSetup({ rootDir: '/repo', verbose: false } as any);
        } finally {
            console.log = original;
        }

        expect(confirm).toHaveBeenCalledWith('Run recommended fixes now?', { default: true });
        expect(messages).not.toContain('?');
    });

    it('requires privileged port redirects on Linux for Docker', async () => {
        setPlatform('linux');
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
            missingRedirects: true,
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.privilegedPorts).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.PrivilegedPorts },
        });
    });

    it('requires privileged port redirects on Linux for Podman', async () => {
        setPlatform('linux');
        vi.mocked(docker.getContainerRuntime).mockResolvedValue(docker.ContainerRuntime.Podman);
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
            missingRedirects: true,
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.privilegedPorts).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.PrivilegedPorts },
        });
    });

    it('skips privileged port redirects on macOS', async () => {
        setPlatform('darwin');
        mockSetupCommands({
            resolver: 'nameserver 127.0.0.1\n',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.privilegedPorts).toEqual({ ok: true, details: 'not needed for docker' });
    });

    it('checks macOS resolver contents', async () => {
        setPlatform('darwin');
        mockSetupCommands({
            resolver: 'nameserver 127.0.0.1\n',
        });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: true,
            detail: '127.0.0.1:53',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.dns).toMatchObject({ ok: true });
        expect(fs.readFile).toHaveBeenCalledWith('/etc/resolver/stamhoofd', 'utf8');
        expect(dnsResolver.setServers).toHaveBeenCalledWith(['127.0.0.1']);
        expect(dnsResolver.resolve4).toHaveBeenCalledWith('dashboard.stamhoofd');
    });

    it('does not wait for macOS resolver lookup when CoreDNS is stopped', async () => {
        setPlatform('darwin');
        mockSetupCommands({
            resolver: 'nameserver 127.0.0.1\n',
        });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: false,
            detail: '127.0.0.1:53',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.dns).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.Services },
        });
        expect(dns.lookup).not.toHaveBeenCalled();
        expect(dnsResolver.resolve4).not.toHaveBeenCalled();
    });

    it('offers service restart for macOS direct CoreDNS query failures without OS resolver lookup', async () => {
        setPlatform('darwin');
        mockSetupCommands({
            resolver: 'nameserver 127.0.0.1\n',
        });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: true,
            detail: '127.0.0.1:53',
        });
        dnsResolver.resolve4.mockResolvedValue([]);

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.dns).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.RestartServices },
        });
        expect(dns.lookup).not.toHaveBeenCalled();
    });

    it('offers repair for mismatching macOS resolver contents', async () => {
        setPlatform('darwin');
        mockSetupCommands({
            resolver: 'nameserver 10.0.0.1\n',
        });

        const report = await checkSetup({ rootDir: '/repo', verbose: false } as any);

        expect(report.dns).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.Dns },
        });
        expect(getRecommendedSetupFixes(report)).toContainEqual({
            key: SetupAutomaticFixKey.Dns,
            label: 'Configure local DNS',
        });
    });

    it('asks before overwriting mismatching macOS resolver contents', async () => {
        setPlatform('darwin');
        mockSetupCommands({
            resolver: 'nameserver 10.0.0.1\n',
        });
        vi.mocked(confirm).mockResolvedValue(false);

        await setupDns({ yes: false, dryRun: false });

        expect(confirm).toHaveBeenCalledWith('Overwrite /etc/resolver/stamhoofd?', {
            default: false,
        });
        expect(execSudo).not.toHaveBeenCalledWith(
            ['cp', expect.any(String), '/etc/resolver/stamhoofd'],
            { label: false },
        );
    });

    it.each([true, false])(
        'retains overwrite confirmation during recommended macOS DNS repair (%s)',
        async (overwrite) => {
            setPlatform('darwin');
            const options = { resolver: 'nameserver 10.0.0.1\n' };
            mockSetupCommands(options);
            vi.spyOn(fs, 'access').mockResolvedValue(undefined);
            vi.mocked(confirm).mockResolvedValueOnce(true).mockResolvedValueOnce(overwrite);
            vi.mocked(execSudo).mockImplementation(async (args) => {
                if (args[0] === 'cp') options.resolver = 'nameserver 127.0.0.1\n';
                return { code: 0, stdout: '', stderr: '', signal: null };
            });

            await runSetup({ rootDir: '/repo', verbosity: RunVerbosity.Quiet } as any);

            expect(confirm).toHaveBeenNthCalledWith(1, 'Run recommended fixes now?', {
                default: true,
            });
            expect(confirm).toHaveBeenNthCalledWith(2, 'Overwrite /etc/resolver/stamhoofd?', {
                default: false,
            });
            expect(confirm).toHaveBeenCalledTimes(2);
            expect(execSudo).toHaveBeenCalledTimes(overwrite ? 2 : 0);
            expect(checkPackageManager).toHaveBeenCalledTimes(2);
        },
    );

    it('offers Homebrew Caddy installation on macOS only', async () => {
        setPlatform('darwin');
        mockSetupCommands({
            resolver: 'nameserver 127.0.0.1\n',
            caddyMissing: true,
        });

        const macReport = await checkSetup({ rootDir: '/repo', verbose: false } as any);
        expect(macReport.caddy).toMatchObject({
            remediation: { action: SetupAutomaticFixKey.Caddy },
        });

        setPlatform('linux');
        mockSetupCommands({
            dns: 'Global: 127.0.0.1:1053\n',
            domains: 'Global: ~stamhoofd\n',
            caddyMissing: true,
        });

        const linuxReport = await checkSetup({ rootDir: '/repo', verbose: false } as any);
        expect(linuxReport.caddy).toMatchObject({
            remediation: { instructions: 'Install Caddy, then run stam setup cert' },
        });
    });

    it('installs Caddy through Homebrew on macOS', async () => {
        setPlatform('darwin');
        mockSetupCommands({ resolver: 'nameserver 127.0.0.1\n' });

        await setupCaddy({ yes: true, dryRun: false });

        expect(run).toHaveBeenCalledWith('brew', ['install', 'caddy'], {
            verbosity: RunVerbosity.Output,
        });
    });

    it('does not report a generated but untrusted macOS CA as ready', async () => {
        setPlatform('darwin');
        mockSetupCommands({ resolver: 'nameserver 127.0.0.1\n', untrustedCert: true });
        vi.mocked(corednsService.status).mockResolvedValue({
            name: 'CoreDNS',
            running: false,
            detail: '',
        });
        vi.spyOn(fs, 'access').mockResolvedValue(undefined);

        const report = await checkSetup({ rootDir: '/repo', generatedDir: '/repo' } as any);

        expect(report.cert).toMatchObject({
            ok: false,
            remediation: { action: SetupAutomaticFixKey.Cert },
        });
        expect(run).toHaveBeenCalledWith(
            'security',
            ['verify-cert', '-c', expect.any(String), '-p', 'ssl', '-l', '-L', '-q'],
            { capture: true, allowFailure: true, verbosity: RunVerbosity.Quiet },
        );
    });

    it('prints the setup report with standardized status labels', () => {
        const messages: string[] = [];
        const original = console.log;
        console.log = (message?: unknown) => {
            messages.push(typeof message === 'string' ? message : '');
        };

        try {
            printSetupReport(
                setupReport({
                    caddy: {
                        ok: true,
                        details: '127.0.0.1:4080, 127.0.0.1:4443, admin 127.0.0.1:2021',
                    },
                }),
            );
        } finally {
            console.log = original;
        }

        expect(messages.join('\n')).toContain('Checking Stamhoofd local development setup');
        expect(messages.join('\n')).toContain('Podman / Docker');
        expect(messages.join('\n')).toContain('pnpm');
        expect(messages.join('\n')).toContain('ready');
        expect(messages.join('\n')).toContain(
            '127.0.0.1:4080, 127.0.0.1:4443, admin 127.0.0.1:2021',
        );
    });
});

function setupReport(overrides: Partial<SetupReport>): SetupReport {
    return {
        node: ok(),
        pnpm: ok(),
        vcs: ok(),
        docker: ok(),
        privilegedPorts: ok(),
        caddy: ok(),
        dns: ok(),
        cert: ok(),
        shell: { ...ok(), optional: true },
        npm: { ...ok(), optional: true },
        mysql: { ...ok(), optional: true },
        ...overrides,
    };
}

function ok(): CheckResult {
    return { ok: true, details: 'ok' };
}

function missingManual(details: string): CheckResult {
    return {
        ok: false,
        details,
        remediation: { instructions: 'manual fix', reason: 'No automatic repair available.' },
    };
}

function missingAutomatic(key: SetupAutomaticFixKey, label: string): CheckResult {
    return { ok: false, details: 'missing', remediation: { action: key, label } };
}

function mockSetupCommands(options: {
    dns?: string;
    domains?: string;
    query?: string;
    resolver?: string;
    missingRedirects?: boolean;
    caddyMissing?: boolean;
    untrustedCert?: boolean;
}): void {
    vi.spyOn(fs, 'readFile').mockImplementation(async (filePath) => {
        if (filePath === '/etc/resolver/stamhoofd') {
            if (options.resolver === undefined) {
                const error = new Error('missing') as NodeJS.ErrnoException;
                error.code = 'ENOENT';
                throw error;
            }
            return options.resolver;
        }
        const unexpectedPath =
            typeof filePath === 'string'
                ? filePath
                : Buffer.isBuffer(filePath)
                  ? filePath.toString('utf8')
                  : filePath instanceof URL
                    ? filePath.href
                    : '<file handle>';
        throw new Error(`Unexpected readFile: ${unexpectedPath}`);
    });
    vi.spyOn(fs, 'writeFile').mockResolvedValue(undefined as any);
    vi.spyOn(fs, 'rm').mockResolvedValue(undefined as any);

    vi.mocked(run).mockImplementation(async (command, args) => {
        if (command === '/repo/node_modules/.bin/npm' && args[0] === '--version') {
            return { stdout: '', stderr: 'missing', status: 1 };
        }
        if (command === 'caddy' && args[0] === 'version') {
            return options.caddyMissing
                ? { stdout: '', stderr: 'missing', status: 1 }
                : { stdout: 'v2.10.2\n', stderr: '', status: 0 };
        }
        if (command === 'resolvectl' && args[0] === 'dns') {
            return { stdout: options.dns ?? '', stderr: '', status: 0 };
        }
        if (command === 'resolvectl' && args[0] === 'domain') {
            return { stdout: options.domains ?? '', stderr: '', status: 0 };
        }
        if (command === 'resolvectl' && args[0] === 'query') {
            return {
                stdout: options.query ?? 'dashboard.stamhoofd: 127.0.0.1\n',
                stderr: '',
                status: 0,
            };
        }
        if (command === 'sudo' && args.includes('iptables') && args.includes('-C')) {
            return options.missingRedirects
                ? { stdout: '', stderr: 'missing', status: 1 }
                : { stdout: '', stderr: '', status: 0 };
        }
        if (command === 'security' && args[0] === 'verify-cert') {
            if (options.untrustedCert)
                return { stdout: '', stderr: 'certificate not trusted', status: 1 };
            return { stdout: '', stderr: '', status: 0 };
        }
        if (command === 'sudo' || command === 'brew') {
            return { stdout: '', stderr: '', status: 0 };
        }

        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
    });
}

function setPlatform(platform: NodeJS.Platform): void {
    Object.defineProperty(process, 'platform', {
        value: platform,
        configurable: true,
    });
}
