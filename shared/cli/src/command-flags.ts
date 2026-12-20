import { Flags } from '@oclif/core';
import type { MysqlTarget } from './config/mysql-mode.js';
import { isMysqlMode, mysqlModes, resolveMysqlTarget } from './config/mysql-mode.js';

export const fixFlag = Flags.boolean({
    description: 'Automatically fix problems where supported',
    default: false,
});

export const verboseFlag = Flags.boolean({
    description: 'Print extra diagnostics while running',
    default: false,
});

export const servicesOptionFlag = Flags.boolean({
    allowNo: true,
    description: 'Start shared services before the selected target',
});

export const stripeFlag = Flags.boolean({
    allowNo: true,
    default: true,
    description: 'Start a Stripe listener for the selected instance',
});

export const yesFlag = Flags.boolean({
    char: 'y',
    default: false,
    description: 'Skip confirmation prompts',
});

export const dryRunFlag = Flags.boolean({
    default: false,
    description: 'Preview changes without applying them',
});

export const openFlag = Flags.boolean({
    default: false,
    description: 'Open the dashboard in your browser',
});

export const ciFlag = Flags.boolean({
    default: false,
    description: 'Run in non-interactive CI-style mode',
});

export const mysqlFlag = Flags.string({
    description:
        'Where MySQL runs for this run, overriding the MySQL mode of this computer (see stam setup mysql)',
    options: [...mysqlModes],
});

/** The MySQL of a test run: the `--mysql` flag, or the MySQL mode of this computer. */
export function mysqlTargetFromFlag(value: string | undefined): MysqlTarget {
    return resolveMysqlTarget({ mode: isMysqlMode(value) ? value : undefined });
}
