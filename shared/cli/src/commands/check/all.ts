import { BaseCommand } from '../../base-command.js';
import { fixFlag } from '../../command-flags.js';
import { format, lint, typecheck } from '../../runtime/monorepo-runner.js';
import { success } from '../../runtime/ux.js';

export default class CheckAll extends BaseCommand {
    static summary = 'Run formatting, lint, and TypeScript checks';
    static description =
        'Run every check and report any failures at the end. Use --fix to apply formatting and lint fixes. Run tests with stam test all.';
    static examples = ['stam check all', 'stam check all --fix'];

    static flags = {
        env: BaseCommand.environmentFlags.env,
        fix: fixFlag,
        ...this.verbosityFlags(),
    };

    async run(): Promise<void> {
        const { context, flags } = await this.parseWithContext(CheckAll);
        const checks = {
            format: () => format(context, flags.fix, context.verbosity),
            lint: () => lint(context, [], flags.fix),
            typecheck: () => typecheck(context),
        };
        const failures: string[] = [];
        for (const [name, check] of Object.entries(checks)) {
            try {
                await check();
            } catch (error) {
                failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        if (failures.length) throw new Error(`Checks failed:\n${failures.join('\n')}`);
        success('All checks passed');
    }
}
