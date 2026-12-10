import { BaseCommand } from '../../base-command.js';
import { fixFlag } from '../../command-flags.js';
import { format } from '../../runtime/monorepo-runner.js';

export default class CheckFormat extends BaseCommand {
    static summary = 'Check repository formatting with ESLint and Oxfmt';
    static description = 'Check formatting across the repository, or apply formatting with --fix.';
    static examples = ['stam check format', 'stam check format --fix'];

    static flags = {
        fix: fixFlag,
    };

    async run(): Promise<void> {
        const { flags, context } = await this.parseWithContext(CheckFormat);
        await format(context, flags.fix);
    }
}
