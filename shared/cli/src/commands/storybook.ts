import { BaseCommand } from '../base-command.js';
import { runStorybook } from '../workflows/start-storybook.js';

export default class Storybook extends BaseCommand {
    static override exportCommandTraces = false;
    static summary = 'Run the Storybook of @stamhoofd/ui';
    static description =
        'Use this to browse the design system components. It needs no running services and picks the next free port from 6006, so every worktree can run its own Storybook.';
    static examples = ['stam storybook'];

    async run(): Promise<void> {
        const { context } = await this.parseWithContext(Storybook);
        await runStorybook(context);
    }
}
