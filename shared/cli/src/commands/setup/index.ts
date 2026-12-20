import path from 'node:path';
import { Args } from '@oclif/core';
import { BaseCommand } from '../../base-command.js';
import { dryRunFlag, yesFlag } from '../../command-flags.js';
import { getProjectPath } from '../../context/project-path.js';
import { confirm } from '../../runtime/ux.js';
import { RunVerbosity } from '../../runtime/command-runner.js';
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

export enum SetupAction {
    Caddy = 'caddy',
    Cert = 'cert',
    Dns = 'dns',
    Mysql = 'mysql',
    Node = 'node',
    Pnpm = 'pnpm',
    PrivilegedPorts = 'privileged-ports',
    Shortcut = 'shortcut',
    Vcs = 'vcs',
}

const setupActions = Object.values(SetupAction);

export default class Setup extends BaseCommand {
    static summary = 'Prepare this machine for local development';
    static description =
        'Use this first on a new machine, or when DNS, certificates, or container runtime access for local development stopped working.';
    static examples = [
        'stam setup',
        'stam setup node',
        'stam setup pnpm',
        'stam setup dns --dry-run',
        'stam setup mysql',
        'stam setup privileged-ports --dry-run',
        'stam setup caddy',
        'stam setup cert --yes --verbose',
        'stam setup shortcut',
        'stam setup vcs --dry-run',
    ];

    static args = {
        action: Args.string({
            description: 'Setup action to run directly',
            options: [...setupActions],
            required: false,
        }),
    };

    static flags = { ...this.verbosityFlags(), yes: yesFlag, 'dry-run': dryRunFlag };

    async run(): Promise<void> {
        const parsed = await this.parse(Setup);
        const { args, flags } = parsed;
        const rootDir = path.resolve(getProjectPath());

        if (args.action === SetupAction.Vcs) {
            await setupVcs(rootDir, {
                yes: flags.yes,
                dryRun: flags['dry-run'],
                verbosity: flags.quiet
                    ? RunVerbosity.Quiet
                    : flags.verbose
                      ? RunVerbosity.Output
                      : RunVerbosity.Command,
            });
            return;
        }

        if (args.action === SetupAction.Node) {
            await setupNodeVersion(rootDir, { dryRun: flags['dry-run'] });
            return;
        }

        if (args.action === SetupAction.Mysql) {
            await setupMysql({ yes: flags.yes, dryRun: flags['dry-run'] });
            return;
        }

        if (args.action === SetupAction.Pnpm) {
            await setupPackageManager(rootDir, { dryRun: flags['dry-run'] });
            return;
        }

        if (!args.action) {
            const nodeCheck = await checkNodeVersion(rootDir);
            if (!nodeCheck.ok) {
                printNodeVersionStatus(nodeCheck);
                if (
                    await confirm(`Install Node.js ${nodeCheck.expected} now?`, { default: true })
                ) {
                    await setupNodeVersion(rootDir);
                }
                return;
            }
        }

        const { context } = await this.parseWithContext(Setup, parsed);

        if (args.action === SetupAction.Dns) {
            await setupDns({ yes: flags.yes, dryRun: flags['dry-run'] });
            return;
        }

        if (args.action === SetupAction.PrivilegedPorts) {
            await setupPrivilegedPortRedirects({ yes: flags.yes, dryRun: flags['dry-run'] });
            return;
        }

        if (args.action === SetupAction.Caddy) {
            await setupCaddy({ yes: flags.yes, dryRun: flags['dry-run'] });
            return;
        }

        if (args.action === SetupAction.Cert) {
            await setupCert(context, { yes: flags.yes, dryRun: flags['dry-run'] });
            return;
        }

        if (args.action === SetupAction.Shortcut) {
            await setupShellShortcut({ dryRun: flags['dry-run'] });
            return;
        }

        await runSetup(context, { yes: flags.yes, dryRun: flags['dry-run'] });
    }
}
