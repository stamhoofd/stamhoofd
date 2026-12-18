import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Parser } from '@oclif/core';
import Setup, { SetupAction } from './index.js';
import { confirm } from '../../runtime/ux.js';
import {
    runSetup,
    setupCaddy,
    setupCert,
    setupDns,
    setupPrivilegedPortRedirects,
} from '../../workflows/setup-machine.js';
import {
    checkNodeVersion,
    printNodeVersionStatus,
    setupNodeVersion,
} from '../../workflows/setup-node.js';
import { setupMysql } from '../../workflows/setup-mysql.js';
import { setupPackageManager } from '../../workflows/setup-package-manager.js';
import { setupShellShortcut } from '../../workflows/setup-shell.js';
import { setupVcs } from '../../workflows/setup-vcs.js';
import { RunVerbosity } from '../../runtime/command-runner.js';

vi.mock('../../workflows/setup-vcs.js', () => ({ setupVcs: vi.fn() }));

vi.mock('../../workflows/setup-machine.js', () => ({
    runSetup: vi.fn(),
    setupCert: vi.fn(),
    setupDns: vi.fn(),
    setupCaddy: vi.fn(),
    setupPrivilegedPortRedirects: vi.fn(),
}));

vi.mock('../../workflows/setup-shell.js', () => ({
    setupShellShortcut: vi.fn(),
}));

vi.mock('../../workflows/setup-node.js', () => ({
    checkNodeVersion: vi.fn(),
    printNodeVersionStatus: vi.fn(),
    setupNodeVersion: vi.fn(),
}));

vi.mock('../../workflows/setup-mysql.js', () => ({
    setupMysql: vi.fn(),
}));

vi.mock('../../workflows/setup-package-manager.js', () => ({
    setupPackageManager: vi.fn(),
}));

vi.mock('../../runtime/ux.js', () => ({
    confirm: vi.fn(),
}));

describe('Setup command', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(checkNodeVersion).mockResolvedValue({
            ok: true,
            current: 'v22.22.3',
            expected: 'v22.22.3',
            details: 'v22.22.3 matches .nvmrc',
        });
    });

    it('runs the full setup flow without an action', async () => {
        const command = createCommand({
            args: { action: undefined },
            flags: { yes: false, 'dry-run': false, verbose: false },
        });

        await command.run();

        expect(runSetup).toHaveBeenCalledWith(
            {
                context: 'setup',
                rootDir: '/repo',
                verbose: false,
            },
            { yes: false, dryRun: false },
        );
        expect(setupDns).not.toHaveBeenCalled();
        expect(setupCert).not.toHaveBeenCalled();
    });

    it('runs dns setup directly', async () => {
        const command = createCommand({
            args: { action: SetupAction.Dns },
            flags: { yes: true, 'dry-run': true, verbose: true },
        });

        await command.run();

        expect(setupDns).toHaveBeenCalledWith({ yes: true, dryRun: true });
        expect(runSetup).not.toHaveBeenCalled();
    });

    it.each([
        [SetupAction.PrivilegedPorts, setupPrivilegedPortRedirects],
        [SetupAction.Caddy, setupCaddy],
    ] as const)(
        'parses and dispatches %s with confirmation and preview flags',
        async (action, repair) => {
            for (const enabled of [false, true]) {
                const parsed = await Parser.parse(
                    [action, ...(enabled ? ['--yes', '--dry-run'] : [])],
                    { args: Setup.args, flags: Setup.flags },
                );
                const command = createCommand({
                    args: { action: parsed.args.action as SetupAction },
                    flags: {
                        yes: parsed.flags.yes,
                        'dry-run': parsed.flags['dry-run'],
                        verbose: false,
                    },
                });
                await command.run();
                expect(repair).toHaveBeenLastCalledWith({ yes: enabled, dryRun: enabled });
            }
            expect(runSetup).not.toHaveBeenCalled();
            expect(setupDns).not.toHaveBeenCalled();
        },
    );

    it('runs vcs setup without creating development context', async () => {
        const command = createCommand({
            args: { action: SetupAction.Vcs },
            flags: { yes: true, 'dry-run': true, verbose: true },
        });
        await command.run();
        expect(setupVcs).toHaveBeenCalledWith(expect.any(String), {
            yes: true,
            dryRun: true,
            verbosity: RunVerbosity.Output,
        });
        expect((command as any).createContext).not.toHaveBeenCalled();
        expect(runSetup).not.toHaveBeenCalled();
    });

    it('runs cert setup directly', async () => {
        const command = createCommand({
            args: { action: SetupAction.Cert },
            flags: { yes: true, 'dry-run': true, verbose: false },
        });

        await command.run();

        expect(setupCert).toHaveBeenCalledWith(
            { context: 'setup', rootDir: '/repo', verbose: false },
            { yes: true, dryRun: true },
        );
        expect(runSetup).not.toHaveBeenCalled();
    });

    it('chooses the MySQL mode without creating development context', async () => {
        const command = createCommand({
            args: { action: SetupAction.Mysql },
            flags: { yes: true, 'dry-run': true, verbose: false },
        });

        await command.run();

        expect(setupMysql).toHaveBeenCalledWith({ yes: true, dryRun: true });
        expect((command as any).createContext).not.toHaveBeenCalled();
        expect(runSetup).not.toHaveBeenCalled();
    });

    it('installs the shell shortcut directly', async () => {
        const command = createCommand({
            args: { action: SetupAction.Shortcut },
            flags: { yes: false, 'dry-run': true, verbose: false },
        });

        await command.run();

        expect(setupShellShortcut).toHaveBeenCalledWith({ dryRun: true });
        expect(runSetup).not.toHaveBeenCalled();
    });

    it('installs the configured Node.js version directly', async () => {
        const command = createCommand({
            args: { action: SetupAction.Node },
            flags: { yes: false, 'dry-run': false, verbose: true },
        });

        await command.run();

        expect(setupNodeVersion).toHaveBeenCalledWith(expect.any(String), { dryRun: false });
        expect(runSetup).not.toHaveBeenCalled();
    });

    it('repairs pnpm directly before creating the full setup context', async () => {
        const command = createCommand({
            args: { action: SetupAction.Pnpm },
            flags: { yes: false, 'dry-run': true, verbose: true },
        });

        await command.run();

        expect(setupPackageManager).toHaveBeenCalledWith(expect.any(String), { dryRun: true });
        expect((command as any).createContext).not.toHaveBeenCalled();
        expect(runSetup).not.toHaveBeenCalled();
    });

    it('offers to install Node.js before creating the full setup context', async () => {
        vi.mocked(checkNodeVersion).mockResolvedValue({
            ok: false,
            current: 'v22.21.1',
            expected: 'v22.22.3',
            details: 'v22.21.1 is active, but .nvmrc requires v22.22.3',
        });
        vi.mocked(confirm).mockResolvedValue(true);
        const command = createCommand({
            args: { action: undefined },
            flags: { yes: false, 'dry-run': false, verbose: true },
        });

        await command.run();

        expect(printNodeVersionStatus).toHaveBeenCalled();
        expect(confirm).toHaveBeenCalledWith('Install Node.js v22.22.3 now?', { default: true });
        expect(setupNodeVersion).toHaveBeenCalledWith(expect.any(String));
        expect((command as any).createContext).not.toHaveBeenCalled();
        expect(runSetup).not.toHaveBeenCalled();
    });
});

function createCommand(parseResult: {
    args: { action: SetupAction | undefined };
    flags: { yes: boolean; 'dry-run': boolean; verbose: boolean };
}): Setup {
    const command = new Setup([], {} as any);
    (command as any).config = {};
    (command as any).parse = vi.fn(async () => parseResult);
    (command as any).createContext = vi.fn(async (flags: { verbose?: boolean }) => ({
        context: 'setup',
        rootDir: '/repo',
        verbose: flags.verbose ?? false,
    }));
    return command;
}
