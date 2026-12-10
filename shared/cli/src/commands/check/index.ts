import { BaseCommand } from '../../base-command.js';
import { showHelp } from '../../runtime/show-help.js';

export default class Check extends BaseCommand {
    static summary = 'Run formatting, lint, and TypeScript checks';
    static description =
        'Run checks individually or together with stam check all. Run tests with stam test all.';
    static examples = [
        'stam check lint',
        'stam check typecheck',
        'stam check format',
        'stam check format --fix',
        'stam check all',
    ];

    async run(): Promise<void> {
        await showHelp(this.config, ['check']);
    }
}
